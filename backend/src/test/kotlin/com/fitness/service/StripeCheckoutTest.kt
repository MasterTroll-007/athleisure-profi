package com.fitness.service

import com.fitness.TestFixtures
import com.fitness.config.StripeConfig
import com.fitness.dto.CreateCreditPackageRequest
import com.fitness.dto.UpdateCreditPackageRequest
import com.fitness.entity.CreditPackage
import com.fitness.entity.CreditTransaction
import com.fitness.entity.StripePayment
import com.fitness.repository.CreditPackageRepository
import com.fitness.repository.CreditTransactionRepository
import com.fitness.repository.StripePaymentRepository
import com.fitness.repository.UserRepository
import com.stripe.model.Event
import com.stripe.model.EventDataObjectDeserializer
import com.stripe.model.checkout.Session
import com.stripe.param.checkout.SessionCreateParams
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import jakarta.validation.Validation
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatIllegalArgumentException
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import java.math.BigDecimal
import java.util.Optional
import java.util.UUID

class StripeCheckoutTest {
    private val payments = mockk<StripePaymentRepository>()
    private val packages = mockk<CreditPackageRepository>()
    private val users = mockk<UserRepository>()
    private val ledger = mockk<CreditTransactionRepository>()
    private val config = StripeConfig().apply {
        webhookSecret = "whsec_example"
        successUrl = "https://example.org/success"
        cancelUrl = "https://example.org/cancel"
    }
    private val service = StripeService(config, payments, packages, users, ledger)
    private val credits = CreditService(users, packages, ledger, mockk(), payments, service, mockk(), mockk(), mockk())
    private val userId = UUID.randomUUID()
    private val packageId = UUID.randomUUID()
    private val trainerId = UUID.randomUUID()
    private var pack = CreditPackage(
        id = packageId, trainerId = trainerId, nameCs = "Test", credits = 10, priceCzk = BigDecimal("199.90")
    )
    private val changes = mutableListOf<Int>()
    private val entries = mutableListOf<CreditTransaction>()
    private var payment = StripePayment(
        userId = userId, stripeSessionId = "cs_example", creditPackageId = packageId,
        amount = pack.priceCzk, status = "pending"
    )

    init {
        every { users.findById(userId) } returns Optional.of(TestFixtures.user(trainerId = trainerId))
        every { packages.findById(packageId) } answers { Optional.of(pack) }
        every { payments.save(any<StripePayment>()) } answers { firstArg<StripePayment>().also { payment = it } }
        every { payments.findByStripeSessionIdForUpdate("cs_example") } answers { payment }
        every { users.updateCredits(userId, capture(changes)) } returns 1
        every { ledger.save(capture(entries)) } answers { firstArg() }
    }

    private fun checkout(): SessionCreateParams {
        lateinit var params: SessionCreateParams
        Mockito.mockStatic(Session::class.java).use { stripe ->
            stripe.`when`<Session> { Session.create(Mockito.any(SessionCreateParams::class.java)) }.thenAnswer {
                params = it.getArgument(0)
                Session().apply { id = "cs_example"; url = "https://example.org/checkout" }
            }
            service.createCheckoutSession(userId, packageId, "client@example.org")
        }
        return params
    }

    private fun settle(metadata: Map<String, String> = emptyMap(), raw: String? = null) {
        val session = Session().apply {
            id = "cs_example"
            paymentIntent = "pi_example"
            paymentStatus = "paid"
            this.metadata = metadata
        }
        val event = Mockito.mock(Event::class.java)
        val data = Mockito.mock(EventDataObjectDeserializer::class.java)
        Mockito.`when`(event.type).thenReturn("checkout.session.completed")
        Mockito.`when`(event.dataObjectDeserializer).thenReturn(data)
        Mockito.`when`(data.`object`).thenReturn(if (raw == null) Optional.of(session) else Optional.empty())
        assertThat(service.handleWebhookEvent(event, raw)).isEqualTo(WebhookResult.Success)
    }

    @Test
    fun `reject package amounts smaller than one haler at the request boundary`() {
        Validation.buildDefaultValidatorFactory().use { factory ->
            val validator = factory.validator
            val price = BigDecimal("199.999")
            val create = CreateCreditPackageRequest(nameCs = "Test", credits = 10, priceCzk = price)
            assertThat(validator.validate(create).map { it.propertyPath.toString() }).containsExactly("priceCzk")
            assertThat(validator.validate(UpdateCreditPackageRequest(priceCzk = price))).hasSize(1)
            assertThat(validator.validate(create.copy(priceCzk = BigDecimal("199.99")))).isEmpty()
        }
    }

    @Test
    fun `nonpositive credits cannot start a real or simulated purchase`() {
        config.simulationEnabled = true
        Mockito.mockStatic(Session::class.java).use { sessions ->
            for (count in listOf(0, -1)) {
                pack = pack.copy(credits = count)
                assertThatIllegalArgumentException().isThrownBy {
                    credits.purchaseCredits(userId.toString(), packageId.toString())
                }
                assertThatIllegalArgumentException().isThrownBy {
                    service.createCheckoutSession(userId, packageId, "client@example.org")
                }
                assertThatIllegalArgumentException().isThrownBy {
                    credits.simulatePaymentSuccess("cs_example", userId.toString())
                }
            }
            sessions.verifyNoInteractions()
        }
        verify(exactly = 0) { payments.save(any<StripePayment>()) }
        assertThat(changes).isEmpty()
        assertThat(entries).isEmpty()
    }

    @Test
    fun `Stripe and simulation both retain the package seller and Czech name at checkout`() {
        pack = pack.copy(nameCs = "10 kreditů", nameEn = "10 credits")
        val params = checkout()
        assertThat(payment.sellerId).isEqualTo(trainerId)
        assertThat(payment.purchasedPackageName).isEqualTo("10 kreditů")
        assertThat(params.lineItems.single().priceData.productData.name).isEqualTo(payment.purchasedPackageName)

        config.simulationEnabled = true
        pack = pack.copy(nameCs = "Nový balíček")
        credits.purchaseCredits(userId.toString(), packageId.toString())
        assertThat(payment.status).isEqualTo("completed")
        assertThat(payment.sellerId).isEqualTo(trainerId)
        assertThat(payment.purchasedPackageName).isEqualTo("Nový balíček")
        assertThat(entries.single().note).isEqualTo("Nákup: Nový balíček")
        assertThat(changes).containsExactly(10)
    }

    @Test
    fun `invalid signature cannot confirm a payment`() {
        assertThat(service.verifyWebhookSignature("{}", "t=123,v1=invalid")).isNull()
        assertThat(changes).isEmpty()
    }

    @Test
    fun `checkout keeps both decimal places`() {
        assertThat(checkout().lineItems.single().priceData.unitAmount).isEqualTo(19990L)
        assertThat(payment.amount).isEqualByComparingTo("199.90")
        pack = pack.copy(priceCzk = BigDecimal("199.99"))
        assertThat(checkout().lineItems.single().priceData.unitAmount).isEqualTo(19999L)
    }

    @Test
    fun `an edited package cannot change a purchase even on webhook redelivery`() {
        pack = pack.copy(nameCs = "10 kreditů", nameEn = "10 credits")
        checkout()
        pack = pack.copy(nameCs = "Nový balíček – 6 kreditů", credits = 6)
        repeat(2) { settle(mapOf("credits" to "6")) }
        assertThat(changes).containsExactly(10)
        assertThat(entries.map { it.amount }).containsExactly(10)
        assertThat(entries.single().note).isEqualTo("Nákup: 10 kreditů")
    }

    @Test
    fun `a deleted package cannot prevent a paid purchase from settling`() {
        checkout()
        payment = payment.copy(creditPackageId = null)
        settle()
        assertThat(changes).containsExactly(10)
        assertThat(entries.map { it.amount }).containsExactly(10)
        assertThat(entries.single().note).isEqualTo("Nákup: Test")
    }

    @Test
    fun `previously opened checkout honors the signed metadata`() {
        pack = pack.copy(credits = 6)
        settle(mapOf("credits" to "10"))
        assertThat(changes).containsExactly(10)
        assertThat(payment.status).isEqualTo("completed")
        assertThat(payment.purchasedCredits).isEqualTo(10)
    }

    @Test
    fun `a newer Stripe API version can use the same metadata on the verified JSON path`() {
        pack = pack.copy(credits = 6)
        settle(raw = """{"data":{"object":{"id":"cs_example","payment_intent":"pi_example","payment_status":"paid","metadata":{"credits":"10"}}}}""")
        assertThat(changes).containsExactly(10)
    }

    @Test
    fun `simulated settlement credits the snapshot once after the package is edited or deleted`() {
        config.simulationEnabled = true
        checkout()
        pack = pack.copy(nameCs = "Nový balíček", credits = 6)

        listOf(packageId, null).forEach { id ->
            payment = payment.copy(status = "pending", creditPackageId = id)
            repeat(2) { credits.simulatePaymentSuccess("cs_example", userId.toString()) }
        }

        assertThat(changes).containsExactly(10, 10)
        assertThat(entries.map { it.amount }).containsExactly(10, 10)
        assertThat(entries.map { it.note }).containsExactly("Nákup (simulace): Test", "Nákup (simulace): Test")
    }

    @Test
    fun `legacy payments without a snapshot or metadata still settle once`() {
        repeat(2) { settle() }
        assertThat(changes).containsExactly(10)
        assertThat(entries.map { it.amount }).containsExactly(10)
        assertThat(entries.single().note).isEqualTo("Nákup: Test")
        assertThat(payment.purchasedPackageName).isNull()
    }
}
