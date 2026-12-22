package com.fitness.repository

import com.fitness.entity.StripePayment
import jakarta.persistence.LockModeType
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.math.BigDecimal
import java.time.Instant
import java.util.*

// Legacy checkouts lack a seller. Prefer the package owner over the buyer's current trainer.
private const val TRAINER_PAYMENTS = """
    FROM StripePayment p
    LEFT JOIN CreditPackage c ON c.id = p.creditPackageId
    LEFT JOIN User u ON u.id = p.userId
    WHERE COALESCE(p.sellerId, c.trainerId, u.trainerId) = :trainerId
"""

interface PaymentMonthSummary {
    val month: String
    val paidTotal: BigDecimal
    val paidCount: Long
    val pendingCount: Long
}

@Repository
interface StripePaymentRepository : JpaRepository<StripePayment, UUID> {
    fun findByStripeSessionId(stripeSessionId: String): StripePayment?

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM StripePayment p WHERE p.stripeSessionId = :stripeSessionId")
    fun findByStripeSessionIdForUpdate(stripeSessionId: String): StripePayment?

    fun findByStripePaymentIntentId(stripePaymentIntentId: String): StripePayment?
    fun findByStripeChargeId(stripeChargeId: String): StripePayment?
    fun findByUserId(userId: UUID): List<StripePayment>
    fun findAllByOrderByCreatedAtDesc(): List<StripePayment>

    @Query("SELECT p $TRAINER_PAYMENTS ORDER BY p.createdAt DESC")
    fun findByTrainerIdOrderByCreatedAtDesc(trainerId: UUID): List<StripePayment>

    @Query(
        value = "SELECT p $TRAINER_PAYMENTS ORDER BY p.createdAt DESC",
        countQuery = "SELECT COUNT(p) $TRAINER_PAYMENTS"
    )
    fun findByTrainerIdOrderByCreatedAtDesc(trainerId: UUID, pageable: Pageable): Page<StripePayment>

    @Query(value = """
        SELECT to_char(CAST(p.created_at AS timestamptz) AT TIME ZONE 'Europe/Prague', 'YYYY-MM') AS month,
               COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'completed'), 0) AS "paidTotal",
               COUNT(*) FILTER (WHERE p.status = 'completed') AS "paidCount",
               COUNT(*) FILTER (WHERE p.status IN ('pending', 'processing')) AS "pendingCount"
        FROM stripe_payments p
        LEFT JOIN credit_packages c ON c.id = p.credit_package_id
        LEFT JOIN users u ON u.id = p.user_id
        WHERE COALESCE(p.seller_id, c.trainer_id, u.trainer_id) = :trainerId
        GROUP BY 1
    """, nativeQuery = true)
    fun monthlySummary(trainerId: UUID): List<PaymentMonthSummary>

    @Query("""
        SELECT p $TRAINER_PAYMENTS
          AND p.createdAt >= :from
          AND p.createdAt < :to
        ORDER BY p.createdAt ASC
    """)
    fun findByTrainerIdAndCreatedAtBetween(
        trainerId: UUID,
        from: Instant,
        to: Instant
    ): List<StripePayment>
}
