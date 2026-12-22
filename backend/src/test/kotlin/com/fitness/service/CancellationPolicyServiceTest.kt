package com.fitness.service

import com.fitness.controller.admin.AdminCancellationPolicyController
import com.fitness.dto.UpdateCancellationPolicyRequest
import com.fitness.entity.CancellationPolicy
import com.fitness.entity.Reservation
import com.fitness.entity.Slot
import com.fitness.entity.SlotStatus
import com.fitness.repository.CancellationPolicyRepository
import com.fitness.repository.ReservationRepository
import com.fitness.repository.SlotRepository
import com.fitness.security.UserPrincipal
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import java.time.LocalDate
import java.time.LocalTime
import java.util.Optional
import java.util.UUID

class CancellationPolicyServiceTest {
    private val cancellationPolicyRepository = mockk<CancellationPolicyRepository>()
    private val reservationRepository = mockk<ReservationRepository>()
    private val slotRepository = mockk<SlotRepository>()
    private val service = CancellationPolicyService(cancellationPolicyRepository, reservationRepository, slotRepository)
    private val controller = AdminCancellationPolicyController(service)

    @ParameterizedTest
    @ValueSource(booleans = [true, false])
    fun `GET preserves the trainer's saved policy without writing`(active: Boolean) {
        val trainerId = UUID.randomUUID()
        val existing = policy(trainerId, fullRefundHours = 48, partialRefundHours = 8, partialRefundPercentage = 60)
            .copy(isActive = active)
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns existing

        val result = controller.getCancellationPolicy(principal(trainerId)).body!!

        assertThat(result.id).isEqualTo(existing.id.toString())
        assertThat(result.isActive).isEqualTo(active)
        assertThat(result.fullRefundHours).isEqualTo(48)
        assertThat(result.partialRefundHours).isEqualTo(8)
        assertThat(result.partialRefundPercentage).isEqualTo(60)
        verify(exactly = 0) { cancellationPolicyRepository.save(any()) }
    }

    @Test
    fun `GET returns an inactive draft without creating a policy`() {
        val trainerId = UUID.randomUUID()
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns null

        val draft = controller.getCancellationPolicy(principal(trainerId)).body!!

        assertThat(draft.id).isEqualTo(UUID(0, 0).toString())
        assertThat(draft.fullRefundHours).isEqualTo(24)
        assertThat(draft.noRefundHours).isZero()
        assertThat(draft.partialRefundHours).isNull()
        assertThat(draft.partialRefundPercentage).isNull()
        assertThat(draft.isActive).isFalse()
        verify(exactly = 0) { cancellationPolicyRepository.save(any()) }
    }

    @Test
    fun `first policy save keeps the draft inactive unless explicitly enabled`() {
        val trainerId = UUID.randomUUID()
        val policyId = UUID.randomUUID()
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns null
        every { cancellationPolicyRepository.save(any()) } answers { firstArg<CancellationPolicy>().copy(id = policyId) }

        val saved = service.updatePolicy(trainerId, UpdateCancellationPolicyRequest(fullRefundHours = 36))

        assertThat(saved.id).isEqualTo(policyId.toString())
        assertThat(saved.fullRefundHours).isEqualTo(36)
        assertThat(saved.isActive).isFalse()
        verify { cancellationPolicyRepository.save(match { it.trainerId == trainerId && !it.isActive }) }
    }

    @Test
    fun `enabling the unsaved policy uses the displayed hours`() {
        val trainerId = UUID.randomUUID()
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns null
        every { cancellationPolicyRepository.save(any()) } answers { firstArg() }

        val enabled = service.updatePolicy(trainerId, UpdateCancellationPolicyRequest(isActive = true))

        assertThat(enabled.fullRefundHours).isEqualTo(24)
        assertThat(enabled.isActive).isTrue()
    }

    @Test
    fun `update policy preserves omitted fields and can clear partial refund`() {
        val trainerId = UUID.randomUUID()
        val existing = policy(
            trainerId,
            fullRefundHours = 24,
            partialRefundHours = 6,
            partialRefundPercentage = 50,
            noRefundHours = 1
        )
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns existing
        every { cancellationPolicyRepository.save(any()) } answers { firstArg() }

        val updated = service.updatePolicy(
            trainerId,
            UpdateCancellationPolicyRequest(fullRefundHours = 36, clearPartialRefund = true, isActive = false)
        )

        assertThat(updated.fullRefundHours).isEqualTo(36)
        assertThat(updated.partialRefundHours).isNull()
        assertThat(updated.partialRefundPercentage).isNull()
        assertThat(updated.noRefundHours).isEqualTo(1)
        assertThat(updated.isActive).isFalse()
    }

    @Test
    fun `refund percentage covers no policy inactive full partial and no refund`() {
        val trainerId = UUID.randomUUID()
        val active = policy(
            trainerId,
            fullRefundHours = 24,
            partialRefundHours = 6,
            partialRefundPercentage = 50,
            noRefundHours = 0
        )

        assertThat(service.calculateRefundPercentage(null, 1.0)).isEqualTo(100 to "NO_POLICY")
        assertThat(service.calculateRefundPercentage(active.copy(isActive = false), 1.0)).isEqualTo(100 to "NO_POLICY")
        assertThat(service.calculateRefundPercentage(active, 24.0)).isEqualTo(100 to "FULL_REFUND")
        assertThat(service.calculateRefundPercentage(active, 6.0)).isEqualTo(50 to "PARTIAL_REFUND")
        assertThat(service.calculateRefundPercentage(active, 1.0)).isEqualTo(0 to "NO_REFUND")
    }

    @Test
    fun `calculate refund preview returns credit amount from policy percentage`() {
        val trainerId = UUID.randomUUID()
        val reservationId = UUID.randomUUID()
        val reservation = Reservation(
            id = reservationId,
            userId = UUID.randomUUID(),
            slotId = UUID.randomUUID(),
            date = LocalDate.now().plusDays(2),
            startTime = LocalTime.of(10, 0),
            endTime = LocalTime.of(11, 0),
            creditsUsed = 4
        )
        every { reservationRepository.findById(reservationId) } returns Optional.of(reservation)
        every { cancellationPolicyRepository.findByTrainerId(trainerId) } returns policy(
            trainerId,
            fullRefundHours = 24,
            partialRefundHours = 6,
            partialRefundPercentage = 50
        )

        val preview = service.calculateRefund(reservationId, trainerId)

        assertThat(preview.reservationId).isEqualTo(reservationId.toString())
        assertThat(preview.creditsUsed).isEqualTo(4)
        assertThat(preview.refundPercentage).isEqualTo(100)
        assertThat(preview.refundAmount).isEqualTo(4)
        assertThat(preview.policyApplied).isEqualTo("FULL_REFUND")
    }

    @Test
    fun `trainer id for reservation is derived from slot when present`() {
        val reservationId = UUID.randomUUID()
        val slotId = UUID.randomUUID()
        val trainerId = UUID.randomUUID()
        every { reservationRepository.findById(reservationId) } returns Optional.of(
            Reservation(
                id = reservationId,
                userId = UUID.randomUUID(),
                slotId = slotId,
                date = LocalDate.of(2026, 5, 10),
                startTime = LocalTime.of(10, 0),
                endTime = LocalTime.of(11, 0)
            )
        )
        every { slotRepository.findById(slotId) } returns Optional.of(
            Slot(
                id = slotId,
                date = LocalDate.of(2026, 5, 10),
                startTime = LocalTime.of(10, 0),
                endTime = LocalTime.of(11, 0),
                status = SlotStatus.RESERVED,
                adminId = trainerId
            )
        )

        assertThat(service.getTrainerIdForReservation(reservationId)).isEqualTo(trainerId)
    }

    private fun principal(trainerId: UUID) = UserPrincipal(trainerId.toString(), "admin@example.test", "admin")

    private fun policy(
        trainerId: UUID,
        fullRefundHours: Int = 24,
        partialRefundHours: Int? = null,
        partialRefundPercentage: Int? = null,
        noRefundHours: Int = 0
    ) = CancellationPolicy(
        id = UUID.randomUUID(),
        trainerId = trainerId,
        fullRefundHours = fullRefundHours,
        partialRefundHours = partialRefundHours,
        partialRefundPercentage = partialRefundPercentage,
        noRefundHours = noRefundHours
    )
}
