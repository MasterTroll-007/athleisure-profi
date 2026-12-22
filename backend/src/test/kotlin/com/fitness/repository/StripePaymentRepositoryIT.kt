package com.fitness.repository

import com.fitness.IntegrationTestBase
import com.fitness.TestFixtures
import com.fitness.entity.CreditPackage
import com.fitness.entity.CreditTransaction
import com.fitness.entity.StripePayment
import com.fitness.service.StripeService
import com.fitness.service.WebhookResult
import com.stripe.model.Event
import com.stripe.model.EventDataObjectDeserializer
import jakarta.persistence.EntityManager
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import java.math.BigDecimal
import java.time.Instant
import java.util.Optional
import java.util.UUID

class StripePaymentRepositoryIT : IntegrationTestBase() {
    @Autowired private lateinit var users: UserRepository
    @Autowired private lateinit var payments: StripePaymentRepository
    @Autowired private lateinit var packages: CreditPackageRepository
    @Autowired private lateinit var ledger: CreditTransactionRepository
    @Autowired private lateinit var stripe: StripeService
    @Autowired private lateinit var entityManager: EntityManager

    @Test
    fun `monthly totals span pages and respect trainer and Prague month boundaries`() {
        val trainer = users.save(TestFixtures.adminUser())
        val other = users.save(TestFixtures.adminUser())
        val client = users.save(TestFixtures.user(trainerId = trainer.id))
        val outsider = users.save(TestFixtures.user(trainerId = other.id))
        fun record(status: String, userId: UUID? = client.id, time: String = "2026-03-31T22:30:00Z") {
            payments.save(StripePayment(
                userId = userId, stripeSessionId = UUID.randomUUID().toString(),
                amount = BigDecimal("199.90"), status = status, createdAt = Instant.parse(time)
            ))
        }

        repeat(21) { record("completed") }
        record("pending")
        record("processing")
        record("refunded")
        record("expired")
        record("completed", outsider.id)
        record("completed", time = "2026-03-31T21:59:59Z")

        val months = payments.monthlySummary(trainer.id!!).associateBy { it.month }
        assertThat(months.keys).containsExactlyInAnyOrder("2026-03", "2026-04")
        assertThat(months.getValue("2026-03").paidTotal).isEqualByComparingTo("199.90")
        val april = months.getValue("2026-04")
        assertThat(april.paidTotal).isEqualByComparingTo("4197.90")
        assertThat(april.paidCount).isEqualTo(21L)
        assertThat(april.pendingCount).isEqualTo(2L)
    }

    @Test
    fun `transfer keeps payments and exported purchases with a single seller even after package deletion`() {
        val sellerId = users.save(TestFixtures.adminUser()).id!!
        val nextId = users.save(TestFixtures.adminUser()).id!!
        val client = users.save(TestFixtures.user(trainerId = sellerId))
        val from = Instant.parse("2026-04-01T00:00:00Z")
        val to = Instant.parse("2026-05-01T00:00:00Z")
        val pack = packages.save(CreditPackage(
            trainerId = sellerId, nameCs = "Test", credits = 5, priceCzk = BigDecimal("199.90")
        ))
        val legacyPack = packages.save(pack.copy(id = null, nameCs = "Legacy"))
        val sale = payments.save(StripePayment(
            userId = client.id, stripeSessionId = UUID.randomUUID().toString(), creditPackageId = pack.id,
            sellerId = sellerId, purchasedCredits = 5, amount = pack.priceCzk, status = "completed", createdAt = from
        ))
        val legacy = payments.save(StripePayment(
            userId = client.id, stripeSessionId = UUID.randomUUID().toString(), creditPackageId = legacyPack.id,
            amount = legacyPack.priceCzk, status = "processing", createdAt = from.plusSeconds(1)
        ))
        ledger.save(CreditTransaction(
            userId = client.id!!, stripePaymentId = sale.stripeSessionId, type = "purchase", amount = 5, createdAt = from
        ))
        entityManager.flush()
        users.save(client.copy(trainerId = nextId))
        packages.delete(pack)
        val withoutPackage = payments.save(StripePayment(
            userId = client.id, stripeSessionId = UUID.randomUUID().toString(),
            amount = BigDecimal("50.00"), status = "completed", createdAt = from.plusSeconds(2)
        ))
        entityManager.flush()
        entityManager.clear()

        val firstPage = PageRequest.of(0, 1, Sort.by("createdAt").descending())
        val page = payments.findByTrainerIdOrderByCreatedAtDesc(sellerId, firstPage)
        assertThat(page.totalElements).isEqualTo(2L)
        assertThat(page.content.single().id).isEqualTo(legacy.id)
        assertThat(payments.findByTrainerIdOrderByCreatedAtDesc(nextId, firstPage).totalElements).isEqualTo(1L)
        assertThat(payments.findByTrainerIdOrderByCreatedAtDesc(sellerId).map { it.id }).containsExactly(legacy.id, sale.id)
        assertThat(payments.findByTrainerIdOrderByCreatedAtDesc(nextId).single().id).isEqualTo(withoutPackage.id)
        val summary = payments.monthlySummary(sellerId).single()
        assertThat(summary.paidTotal).isEqualByComparingTo("199.90")
        assertThat(summary.pendingCount).isEqualTo(1L)
        val nextSummary = payments.monthlySummary(nextId).single()
        assertThat(nextSummary.paidTotal).isEqualByComparingTo("50.00")
        assertThat(nextSummary.pendingCount).isZero()
        assertThat(payments.findByTrainerIdAndCreatedAtBetween(sellerId, from, to).map { it.id })
            .containsExactly(sale.id, legacy.id)
        assertThat(payments.findByTrainerIdAndCreatedAtBetween(nextId, from, to).single().id).isEqualTo(withoutPackage.id)
        assertThat(ledger.findByTrainerIdAndCreatedAtBetween(sellerId, from, to).single().stripePaymentId)
            .isEqualTo(sale.stripeSessionId)
        assertThat(ledger.findByTrainerIdAndCreatedAtBetween(nextId, from, to)).isEmpty()
        assertThat(ledger.sumAmountByTypeAndDateRangeForTrainer("purchase", from, to, sellerId)).isEqualTo(5L)
        assertThat(ledger.sumAmountByTypeAndDateRangeForTrainer("purchase", from, to, nextId)).isNull()
    }

    @Test
    fun `stale accounting save preserves a concurrent settlement`() {
        val payment = payments.save(StripePayment(
            stripeSessionId = "cs_example_${UUID.randomUUID()}",
            amount = BigDecimal("199.90"), status = "processing"
        ))
        entityManager.flush()
        // Native SQL leaves the managed entity stale, like a commit from another transaction.
        val settledRows = entityManager.createNativeQuery(
            "UPDATE stripe_payments SET status = 'completed', purchased_credits = 10 WHERE id = :id"
        ).setParameter("id", payment.id).executeUpdate()
        assertThat(settledRows).isEqualTo(1)

        payments.save(payment.copy(stripeFeeAmount = BigDecimal("5.80"), updatedAt = Instant.now()))
        entityManager.flush()
        entityManager.clear()

        val stored = payments.findById(payment.id!!).orElseThrow()
        assertThat(stored.status).isEqualTo("completed")
        assertThat(stored.purchasedCredits).isEqualTo(10)
        assertThat(stored.stripeFeeAmount).isEqualByComparingTo("5.80")
    }

    @Test
    fun `settling a pre-migration checkout persists its signed credits exactly once`() {
        val client = users.save(TestFixtures.user(credits = 3))
        val pack = packages.save(CreditPackage(nameCs = "Test", credits = 6, priceCzk = BigDecimal("199.90")))
        val sessionId = "cs_example_${UUID.randomUUID()}"
        payments.save(StripePayment(
            userId = client.id, stripeSessionId = sessionId, creditPackageId = pack.id,
            amount = pack.priceCzk, status = "pending"
        ))
        val payload = """{"data":{"object":{"id":"$sessionId","payment_intent":"pi_example","payment_status":"paid","metadata":{"credits":"10"}}}}"""
        val data = Mockito.mock(EventDataObjectDeserializer::class.java)
        Mockito.`when`(data.`object`).thenReturn(Optional.empty())
        val event = Mockito.mock(Event::class.java)
        Mockito.`when`(event.type).thenReturn("checkout.session.completed")
        Mockito.`when`(event.dataObjectDeserializer).thenReturn(data)

        repeat(2) {
            entityManager.flush()
            entityManager.clear()
            assertThat(stripe.handleWebhookEvent(event, payload)).isEqualTo(WebhookResult.Success)
        }
        entityManager.flush()
        entityManager.clear()

        val settled = payments.findByStripeSessionId(sessionId)!!
        assertThat(settled.status).isEqualTo("completed")
        assertThat(settled.purchasedCredits).isEqualTo(10)
        assertThat(users.findById(client.id!!).orElseThrow().credits).isEqualTo(13)
        val entry = ledger.findByUserIdOrderByCreatedAtDesc(client.id!!).single()
        assertThat(entry.amount).isEqualTo(10)
        assertThat(entry.stripePaymentId).isEqualTo(sessionId)
    }
}
