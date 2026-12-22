package com.fitness.service

import com.fitness.entity.CreditPackage
import com.fitness.entity.CreditTransaction
import com.fitness.entity.StripeBalanceTransaction
import com.fitness.entity.StripePayment
import com.fitness.entity.StripePayout
import com.fitness.entity.TransactionType
import com.fitness.entity.User
import com.fitness.repository.CreditPackageRepository
import com.fitness.repository.CreditTransactionRepository
import com.fitness.repository.StripeBalanceTransactionRepository
import com.fitness.repository.StripePaymentRepository
import com.fitness.repository.StripePayoutRepository
import com.fitness.repository.UserRepository
import io.mockk.every
import io.mockk.mockk
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.io.ByteArrayInputStream
import java.math.BigDecimal
import java.time.Instant
import java.time.YearMonth
import java.util.UUID
import java.util.zip.ZipInputStream

class AccountingExportServiceTest {
    private val stripePaymentRepository = mockk<StripePaymentRepository>()
    private val balanceTransactionRepository = mockk<StripeBalanceTransactionRepository>()
    private val payoutRepository = mockk<StripePayoutRepository>()
    private val creditTransactionRepository = mockk<CreditTransactionRepository>()
    private val userRepository = mockk<UserRepository>()
    private val creditPackageRepository = mockk<CreditPackageRepository>()

    private val service = AccountingExportService(
        stripePaymentRepository = stripePaymentRepository,
        balanceTransactionRepository = balanceTransactionRepository,
        payoutRepository = payoutRepository,
        creditTransactionRepository = creditTransactionRepository,
        userRepository = userRepository,
        creditPackageRepository = creditPackageRepository,
        csvExportService = CsvExportService()
    )

    @Test
    fun `monthly accounting package contains reconciled Stripe accounting files`() {
        val trainerId = UUID.randomUUID()
        val clientId = UUID.randomUUID()
        val packageId = UUID.randomUUID()
        val paymentId = UUID.randomUUID()
        val month = YearMonth.of(2026, 5)
        val payment = StripePayment(
            id = paymentId,
            userId = clientId,
            stripeSessionId = "cs_live_123",
            stripePaymentIntentId = "pi_123",
            stripeChargeId = "ch_123",
            stripeBalanceTransactionId = "txn_123",
            amount = BigDecimal("500.00"),
            stripeFeeAmount = BigDecimal("12.34"),
            stripeNetAmount = BigDecimal("487.66"),
            currency = "CZK",
            status = "completed",
            creditPackageId = packageId,
            createdAt = Instant.parse("2026-05-05T10:00:00Z"),
            updatedAt = Instant.parse("2026-05-05T10:05:00Z")
        )
        val balanceTransaction = StripeBalanceTransaction(
            stripeBalanceTransactionId = "txn_123",
            stripeSourceId = "ch_123",
            stripeChargeId = "ch_123",
            stripePaymentIntentId = "pi_123",
            type = "charge",
            reportingCategory = "charge",
            currency = "CZK",
            amountCents = 50000,
            feeCents = 1234,
            netCents = 48766,
            status = "available",
            createdAtStripe = Instant.parse("2026-05-05T10:01:00Z")
        )
        val payout = StripePayout(
            stripePayoutId = "po_123",
            stripeBalanceTransactionId = "txn_payout_123",
            amountCents = 48766,
            currency = "CZK",
            status = "paid",
            createdAtStripe = Instant.parse("2026-05-07T10:00:00Z"),
            arrivalDate = Instant.parse("2026-05-08T00:00:00Z")
        )
        val creditTransaction = CreditTransaction(
            id = UUID.randomUUID(),
            userId = clientId,
            amount = 10,
            type = TransactionType.PURCHASE.value,
            stripePaymentId = "cs_live_123",
            note = "Nákup: Kreditový balíček",
            createdAt = Instant.parse("2026-05-05T10:06:00Z")
        )
        val client = User(
            id = clientId,
            email = "client@test.com",
            passwordHash = "hash",
            firstName = "Jana",
            lastName = "Testova",
            trainerId = trainerId
        )
        val creditPackage = CreditPackage(
            id = packageId,
            trainerId = trainerId,
            nameCs = "Kreditový balíček",
            credits = 10,
            priceCzk = BigDecimal("500.00")
        )

        every { stripePaymentRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns listOf(payment)
        every { creditTransactionRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns listOf(creditTransaction)
        every { payoutRepository.findByCreatedAtStripeBetween(any(), any()) } returns listOf(payout)
        every { balanceTransactionRepository.findByIdsForExport(listOf("txn_123")) } returns listOf(balanceTransaction)
        every { userRepository.findAllById(any<Iterable<UUID>>()) } returns listOf(client)
        every { creditPackageRepository.findAllById(any<Iterable<UUID>>()) } returns listOf(creditPackage)

        val report = service.buildMonthlyPackage(trainerId, month)

        assertThat(report.filename).isEqualTo("accounting-2026-05.zip")
        assertThat(report.summary.grossPaid).isEqualByComparingTo("500.00")
        assertThat(report.summary.stripeFees).isEqualByComparingTo("12.34")
        assertThat(report.summary.netAfterFees).isEqualByComparingTo("487.66")
        assertThat(report.summary.creditsSold).isEqualTo(10)

        val summaryCsv = zipEntry(report.bytes, "summary.csv")
        val summaryHtml = zipEntry(report.bytes, "souhrn.html")
        val paymentsCsv = zipEntry(report.bytes, "payments.csv")
        val payoutsCsv = zipEntry(report.bytes, "payouts.csv")
        val creditMovementsCsv = zipEntry(report.bytes, "credit_movements.csv")

        assertThat(summaryCsv).contains("gross_paid,500.00,CZK", "stripe_fees,12.34,CZK")
        assertThat(summaryHtml)
            .contains("Účetní souhrn", "Hrubé tržby", "500.00&nbsp;Kč", "Jana Testova", "Kreditový balíček")
        assertThat(paymentsCsv).contains("client@test.com", "Kreditový balíček", "cs_live_123", "txn_123")
        assertThat(payoutsCsv).contains("po_123", "487.66", "paid")
        assertThat(creditMovementsCsv).contains("purchase", "10", "cs_live_123")
    }

    @Test
    fun `period accounting package uses inclusive date range in filename and summary`() {
        val trainerId = UUID.randomUUID()
        every { stripePaymentRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns emptyList()
        every { creditTransactionRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns emptyList()
        every { payoutRepository.findByCreatedAtStripeBetween(any(), any()) } returns emptyList()

        val report = service.buildPeriodPackage(
            trainerId = trainerId,
            startDate = java.time.LocalDate.of(2026, 4, 15),
            endDate = java.time.LocalDate.of(2026, 5, 5)
        )

        assertThat(report.filename).isEqualTo("accounting-2026-04-15_2026-05-05.zip")
        assertThat(report.summary.periodStart).isEqualTo(java.time.LocalDate.of(2026, 4, 15))
        assertThat(report.summary.periodEnd).isEqualTo(java.time.LocalDate.of(2026, 5, 5))
        assertThat(zipEntry(report.bytes, "souhrn.html")).contains("15. 4. 2026 - 5. 5. 2026")
    }

    @Test
    fun `payment names and credits come from checkout with a package fallback for legacy rows`() {
        val trainerId = UUID.randomUUID()
        val packageId = UUID.randomUUID()
        val editedPackage = CreditPackage(
            id = packageId,
            trainerId = trainerId,
            nameCs = "Upravený balíček",
            credits = 6,
            priceCzk = BigDecimal("500.00")
        )
        fun payment(session: String, purchasedCredits: Int?, name: String?, creditPackageId: UUID? = packageId) = StripePayment(
            id = UUID.randomUUID(),
            stripeSessionId = session,
            amount = BigDecimal("500.00"),
            status = "completed",
            creditPackageId = creditPackageId,
            createdAt = Instant.parse("2026-05-05T10:00:00Z"),
            purchasedCredits = purchasedCredits,
            purchasedPackageName = name
        )

        every { stripePaymentRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns listOf(
            payment("cs_before_edit", 10, "10 kreditů"),
            payment("cs_after_edit", 6, editedPackage.nameCs),
            payment("cs_legacy", null, null),
            payment("cs_deleted", 25, "25 kreditů", creditPackageId = null),
            payment("cs_unknown", null, null, creditPackageId = null)
        )
        every { creditTransactionRepository.findByTrainerIdAndCreatedAtBetween(trainerId, any(), any()) } returns emptyList()
        every { payoutRepository.findByCreatedAtStripeBetween(any(), any()) } returns emptyList()
        every { creditPackageRepository.findAllById(any<Iterable<UUID>>()) } returns listOf(editedPackage)

        val report = service.buildMonthlyPackage(trainerId, YearMonth.of(2026, 5))

        val csvRows = zipEntry(report.bytes, "payments.csv").trim().lines().drop(1)
            .map { it.split(",") }
            .associateBy { it[12] }
        assertThat(csvRows.mapValues { it.value[5] }).isEqualTo(
            mapOf("cs_before_edit" to "10 kreditů", "cs_after_edit" to editedPackage.nameCs,
                "cs_legacy" to editedPackage.nameCs, "cs_deleted" to "25 kreditů", "cs_unknown" to "")
        )
        assertThat(csvRows.mapValues { it.value[6] }).isEqualTo(
            mapOf("cs_before_edit" to "10", "cs_after_edit" to "6", "cs_legacy" to "6", "cs_deleted" to "25", "cs_unknown" to "")
        )

        val rows = zipEntry(report.bytes, "souhrn.html").split("</tr>")
        fun cells(marker: String) = rows.single { marker in it }
            .split("</td>").dropLast(1).map { it.substringAfterLast(">") }

        assertThat(cells("cs_before_edit").slice(3..4)).containsExactly("10 kreditů", "10")
        assertThat(cells("cs_after_edit").slice(3..4)).containsExactly(editedPackage.nameCs, "6")
        assertThat(cells("cs_legacy").slice(3..4)).containsExactly(editedPackage.nameCs, "6")
        assertThat(cells("cs_deleted").slice(3..4)).containsExactly("25 kreditů", "25")
        assertThat(cells("cs_unknown").slice(3..4)).containsExactly("", "")
        assertThat(cells("<td>5. 5. 2026</td>")[5]).isEqualTo("47")
        assertThat(cells("<td>10 kreditů</td><td class=\"num\">1</td>")[2]).isEqualTo("10")
        assertThat(cells("<td>Upravený balíček</td><td class=\"num\">2</td>")[2]).isEqualTo("12")
        assertThat(cells("<td>25 kreditů</td><td class=\"num\">1</td>")[2]).isEqualTo("25")
        assertThat(cells("<td>Neznámý balíček</td>")[2]).isEqualTo("0")
    }

    private fun zipEntry(bytes: ByteArray, name: String): String {
        ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.name == name) {
                    return zip.readBytes().toString(Charsets.UTF_8)
                }
            }
        }
        error("ZIP entry not found: $name")
    }
}
