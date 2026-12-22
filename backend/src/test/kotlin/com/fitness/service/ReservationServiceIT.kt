package com.fitness.service

import com.fitness.IntegrationTestBase
import com.fitness.TestFixtures
import com.fitness.dto.AdminCreateReservationRequest
import com.fitness.dto.AdminRescheduleReservationRequest
import com.fitness.dto.CreateReservationRequest
import com.fitness.dto.UpdateAdminSettingsRequest
import com.fitness.entity.Reservation
import com.fitness.entity.SlotPricingItem
import com.fitness.entity.Slot
import com.fitness.entity.SlotStatus
import com.fitness.entity.User
import com.fitness.repository.AuditLogRepository
import com.fitness.repository.CreditTransactionRepository
import com.fitness.repository.PricingItemRepository
import com.fitness.repository.ReservationRepository
import com.fitness.repository.SlotPricingItemRepository
import com.fitness.repository.SlotRepository
import com.fitness.repository.TrainingLocationRepository
import com.fitness.repository.UserRepository
import jakarta.persistence.EntityManager
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.dao.PessimisticLockingFailureException
import org.springframework.security.access.AccessDeniedException
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Integration tests for credit deduction, booking constraints and the
 * pessimistic-lock overbooking guard. Requires Docker for Testcontainers.
 */
class ReservationServiceIT : IntegrationTestBase() {

    @Autowired private lateinit var service: ReservationService
    @Autowired private lateinit var slotService: SlotService
    @Autowired private lateinit var adminSettingsService: AdminSettingsService
    @Autowired private lateinit var cancellationPolicyService: CancellationPolicyService
    @Autowired private lateinit var auditLogRepository: AuditLogRepository
    @Autowired private lateinit var transactionManager: PlatformTransactionManager
    @Autowired private lateinit var creditTransactionRepository: CreditTransactionRepository
    @MockitoBean private lateinit var emailService: EmailService
    @Autowired private lateinit var userRepository: UserRepository
    @Autowired private lateinit var slotRepository: SlotRepository
    @Autowired private lateinit var trainingLocationRepository: TrainingLocationRepository
    @Autowired private lateinit var pricingItemRepository: PricingItemRepository
    @Autowired private lateinit var slotPricingItemRepository: SlotPricingItemRepository
    @Autowired private lateinit var reservationRepository: ReservationRepository
    @Autowired private lateinit var entityManager: EntityManager

    private fun createReq(slotId: String, date: LocalDate, time: LocalTime) =
        CreateReservationRequest(
            date = date.toString(),
            startTime = time.toString(),
            endTime = time.plusMinutes(60).toString(),
            slotId = slotId,
            pricingItemId = null,
        )

    private fun createAdmin(adjacentBookingRequired: Boolean = true) =
        userRepository.save(TestFixtures.adminUser().copy(adjacentBookingRequired = adjacentBookingRequired))

    private fun createClient(adminId: UUID, credits: Int = 10, isBlocked: Boolean = false): User =
        userRepository.save(TestFixtures.user(credits = credits, isBlocked = isBlocked, trainerId = adminId))

    private fun createSlot(
        adminId: UUID,
        date: LocalDate = LocalDate.now().plusDays(7),
        start: LocalTime = LocalTime.of(10, 0),
        status: SlotStatus = SlotStatus.UNLOCKED,
        capacity: Int = 1,
    ): Slot =
        slotRepository.save(
            TestFixtures.slot(date = date, start = start, status = status, adminId = adminId, capacity = capacity)
        )

    private fun createAdminReq(
        userId: String,
        slot: Slot,
        deductCredits: Boolean = false,
        pricingItemId: String? = null
    ) =
        AdminCreateReservationRequest(
            userId = userId,
            date = slot.date.toString(),
            startTime = slot.startTime.toString(),
            endTime = slot.endTime.toString(),
            slotId = slot.id!!.toString(),
            deductCredits = deductCredits,
            pricingItemId = pricingItemId,
        )

    private fun soonStartWithinClientLeadTime(): LocalDateTime {
        val now = LocalDateTime.now(ReservationBookingRules.BOOKING_ZONE)
        return generateSequence(1L) { it + 1 }
            .take(ReservationBookingRules.MIN_CLIENT_BOOKING_LEAD_HOURS.toInt() - 1)
            .map { now.plusHours(it).truncatedTo(ChronoUnit.MINUTES) }
            .first { !it.toLocalTime().isAfter(LocalTime.of(22, 30)) }
    }

    @Test
    fun `happy path deducts one credit and creates confirmed reservation`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!, credits = 5)
        val slot = createSlot(admin.id!!)

        val dto = service.createReservation(user.id!!.toString(),
            createReq(slot.id!!.toString(), slot.date, slot.startTime))

        assertThat(dto.status).isEqualTo("confirmed")
        assertThat(dto.creditsUsed).isEqualTo(1)

        // deductCreditsIfSufficient is an @Modifying query that bypasses the
        // first-level cache; clear it so the findById below hits the DB.
        entityManager.flush()
        entityManager.clear()
        val refreshed = userRepository.findById(user.id!!).orElseThrow()
        assertThat(refreshed.credits).isEqualTo(4)
    }

    @Test
    fun `insufficient credits throws and does not persist reservation`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!, credits = 0)
        val slot = createSlot(admin.id!!)

        assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }

        assertThat(reservationRepository.findByUserId(user.id!!)).isEmpty()
    }

    @Test
    fun `past date is rejected`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!)
        val slot = createSlot(admin.id!!, date = LocalDate.now().minusDays(1))

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }
        assertThat(ex.message).contains("past date")
    }

    @Test
    fun `client reservation less than 12 hours ahead is rejected`() {
        val admin = createAdmin(adjacentBookingRequired = false)
        val user = createClient(admin.id!!)
        val startsAt = soonStartWithinClientLeadTime()
        val slot = createSlot(admin.id!!, date = startsAt.toLocalDate(), start = startsAt.toLocalTime())

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(
                user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime)
            )
        }

        assertThat(ex.message).contains("12 hours")
        assertThat(reservationRepository.findByUserId(user.id!!)).isEmpty()
    }

    @Test
    fun `blocked user cannot create reservation`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!, isBlocked = true)
        val slot = createSlot(admin.id!!)

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }
        assertThat(ex.message).contains("blocked")
    }

    @Test
    fun `booking further than 90 days ahead is rejected`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!)
        val slot = createSlot(admin.id!!, date = LocalDate.now().plusDays(200))

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }
        assertThat(ex.message).contains("90 days")
    }

    @Test
    fun `second adjacent booking on the same day is allowed when adjacent booking is enabled`() {
        val admin = createAdmin(adjacentBookingRequired = true)
        val user = createClient(admin.id!!, credits = 10)
        val date = LocalDate.now().plusDays(7)
        val s1 = createSlot(admin.id!!, date = date, start = LocalTime.of(9, 0))
        val s2 = createSlot(admin.id!!, date = date, start = LocalTime.of(10, 0))

        service.createReservation(user.id!!.toString(),
            createReq(s1.id!!.toString(), date, s1.startTime))
        val dto = service.createReservation(user.id!!.toString(),
            createReq(s2.id!!.toString(), date, s2.startTime))

        assertThat(dto.status).isEqualTo("confirmed")
        assertThat(reservationRepository.findByUserId(user.id!!)).hasSize(2)
    }

    @Test
    fun `second booking on the same day is allowed when adjacent booking is disabled`() {
        val admin = createAdmin(adjacentBookingRequired = false)
        val user = createClient(admin.id!!, credits = 10)
        val date = LocalDate.now().plusDays(7)
        val s1 = createSlot(admin.id!!, date = date, start = LocalTime.of(9, 0))
        val s2 = createSlot(admin.id!!, date = date, start = LocalTime.of(13, 0))

        service.createReservation(user.id!!.toString(),
            createReq(s1.id!!.toString(), date, s1.startTime))
        val dto = service.createReservation(user.id!!.toString(),
            createReq(s2.id!!.toString(), date, s2.startTime))

        assertThat(dto.status).isEqualTo("confirmed")
        assertThat(reservationRepository.findByUserId(user.id!!)).hasSize(2)
    }

    @Test
    fun `non adjacent direct booking is rejected when adjacent booking is enabled`() {
        val admin = createAdmin(adjacentBookingRequired = true)
        val client = createClient(admin.id!!, credits = 10)
        val otherClient = createClient(admin.id!!, credits = 10)
        val date = LocalDate.now().plusDays(7)
        val reservedSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(10, 0))
        val nonAdjacentSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(13, 0))

        service.createReservation(otherClient.id!!.toString(),
            createReq(reservedSlot.id!!.toString(), date, reservedSlot.startTime))

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(client.id!!.toString(),
                createReq(nonAdjacentSlot.id!!.toString(), date, nonAdjacentSlot.startTime))
        }
        assertThat(ex.message).contains("adjacent")
    }

    @Test
    fun `non adjacent direct booking is allowed when adjacent booking is disabled`() {
        val admin = createAdmin(adjacentBookingRequired = false)
        val client = createClient(admin.id!!, credits = 10)
        val otherClient = createClient(admin.id!!, credits = 10)
        val date = LocalDate.now().plusDays(7)
        val reservedSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(10, 0))
        val nonAdjacentSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(13, 0))

        service.createReservation(otherClient.id!!.toString(),
            createReq(reservedSlot.id!!.toString(), date, reservedSlot.startTime))
        val dto = service.createReservation(client.id!!.toString(),
            createReq(nonAdjacentSlot.id!!.toString(), date, nonAdjacentSlot.startTime))

        assertThat(dto.status).isEqualTo("confirmed")
    }

    @Test
    fun `reserved slot cannot be booked by client`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!)
        val slot = createSlot(admin.id!!, status = SlotStatus.RESERVED)

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }
        assertThat(ex.message).contains("not available")
    }

    @Test
    fun `request time must match selected slot`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!)
        val slot = createSlot(admin.id!!)

        val ex = assertThrows(IllegalArgumentException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime.plusHours(1)))
        }
        assertThat(ex.message).contains("does not match")
    }

    @Test
    fun `client cannot book another trainers slot`() {
        val ownAdmin = createAdmin()
        val otherAdmin = createAdmin()
        val user = createClient(ownAdmin.id!!)
        val slot = createSlot(otherAdmin.id!!)

        assertThrows(AccessDeniedException::class.java) {
            service.createReservation(user.id!!.toString(),
                createReq(slot.id!!.toString(), slot.date, slot.startTime))
        }
    }

    @Test
    fun `admin reservation keeps multi capacity slot open until full`() {
        val admin = createAdmin()
        val firstUser = createClient(admin.id!!)
        val secondUser = createClient(admin.id!!)
        val slot = createSlot(admin.id!!, capacity = 2)

        service.adminCreateReservation(
            createAdminReq(firstUser.id!!.toString(), slot),
            admin.id!!.toString()
        )

        entityManager.flush()
        entityManager.clear()
        assertThat(slotRepository.findById(slot.id!!).orElseThrow().status).isEqualTo(SlotStatus.UNLOCKED)

        service.adminCreateReservation(
            createAdminReq(secondUser.id!!.toString(), slot),
            admin.id!!.toString()
        )

        entityManager.flush()
        entityManager.clear()
        assertThat(slotRepository.findById(slot.id!!).orElseThrow().status).isEqualTo(SlotStatus.RESERVED)
    }

    @Test
    fun `admin reservation can deduct credits into negative balance`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!, credits = 1)
        val slot = createSlot(admin.id!!)
        val pricingItem = pricingItemRepository.save(
            TestFixtures.pricingItem(credits = 5, adminId = admin.id!!)
        )
        slotPricingItemRepository.save(SlotPricingItem(slotId = slot.id!!, pricingItemId = pricingItem.id!!))

        val dto = service.adminCreateReservation(
            createAdminReq(
                userId = user.id!!.toString(),
                slot = slot,
                deductCredits = true,
                pricingItemId = pricingItem.id!!.toString()
            ),
            admin.id!!.toString()
        )

        assertThat(dto.status).isEqualTo("confirmed")
        assertThat(dto.creditsUsed).isEqualTo(5)

        entityManager.flush()
        entityManager.clear()
        assertThat(userRepository.findById(user.id!!).orElseThrow().credits).isEqualTo(-4)
    }

    @Test
    fun `opening settings and changing adjacent booking preserves full refunds on short notice`() {
        val trainerId = createAdmin().id!!
        val clientId = createClient(trainerId, credits = 0).id!!
        val start = soonStartWithinClientLeadTime()
        val slot = createSlot(trainerId, start.toLocalDate(), start.toLocalTime(), SlotStatus.RESERVED)
        val booking = reservationRepository.save(Reservation(
            userId = clientId, slotId = slot.id, date = slot.date, startTime = slot.startTime,
            endTime = slot.endTime, creditsUsed = 3
        ))

        assertThat(cancellationPolicyService.getOrCreatePolicyForTrainer(trainerId).isActive).isFalse()
        adminSettingsService.updateSettings(trainerId, UpdateAdminSettingsRequest(adjacentBookingRequired = false))
        entityManager.flush()
        entityManager.clear()
        assertThat(cancellationPolicyService.getPolicyForTrainer(trainerId)).isNull()

        val result = service.cancelReservation(clientId.toString(), booking.id.toString())
        assertThat(result.policyApplied).isEqualTo("NO_POLICY")
        assertThat(result.refundAmount).isEqualTo(3)
        entityManager.flush()
        entityManager.clear()
        assertThat(userRepository.findById(clientId).orElseThrow().credits).isEqualTo(3)
        assertThat(slotRepository.findById(slot.id!!).orElseThrow().status).isEqualTo(SlotStatus.UNLOCKED)
    }

    @Test
    fun `trainer note edits preserve cancellation and the refunded group place`() {
        val trainerId = createAdmin().id!!
        val clientId = createClient(trainerId).id!!
        val slot = createSlot(trainerId, capacity = 2)
        val booking = service.adminCreateReservation(
            createAdminReq(clientId.toString(), slot, deductCredits = true), trainerId.toString()
        )
        service.adminCreateReservation(createAdminReq(createClient(trainerId).id.toString(), slot), trainerId.toString())
        service.adminCancelReservation(booking.id, true, trainerId.toString())
        entityManager.flush()
        entityManager.clear()
        val cancelled = reservationRepository.findById(UUID.fromString(booking.id)).orElseThrow()
        assertThat(cancelled.cancelledAt).isNotNull()
        entityManager.clear()

        val edited = service.updateReservationNote(booking.id, "Rebook later", trainerId.toString())
        assertThat(edited.note).isEqualTo("Rebook later")
        assertThat(edited.status).isEqualTo("cancelled")
        assertThat(edited.cancelledAt).isEqualTo(cancelled.cancelledAt.toString())
        entityManager.flush()
        entityManager.clear()
        val saved = reservationRepository.findById(cancelled.id!!).orElseThrow()
        assertThat(saved.note).isEqualTo(edited.note)
        assertThat(saved.status).isEqualTo("cancelled")
        assertThat(saved.cancelledAt).isEqualTo(cancelled.cancelledAt)
        assertThat(slotRepository.findById(slot.id!!).orElseThrow().status).isEqualTo(SlotStatus.UNLOCKED)
        assertThat(reservationRepository.findConfirmedBySlotId(slot.id!!)).hasSize(1)
        assertThat(creditTransactionRepository.findByUserIdOrderByCreatedAtDesc(clientId).map { it.amount })
            .containsExactlyInAnyOrder(-1, 1)
    }

    @Test
    fun `calendar cleanup keeps a slot already started in Prague and removes an empty future group`() {
        val trainerId = createAdmin().id!!
        val started = LocalDateTime.now(ReservationBookingRules.BOOKING_ZONE).minusMinutes(30)
        val time = started.toLocalTime().truncatedTo(ChronoUnit.MINUTES).coerceAtMost(LocalTime.of(22, 59))
        val past = createSlot(trainerId, started.toLocalDate(), time)
        val future = createSlot(trainerId, started.toLocalDate().plusDays(2), time, capacity = 3)
        // Pick a calendar window that excludes both slots regardless of the current hour.
        val startHour = if (time.hour < 12) 14 else 6
        val result = slotService.deleteFutureSlotsOutsideCalendarRange(trainerId, startHour, startHour + 1)

        assertThat(result).isEqualTo(CalendarRangeCleanupResult(1, 0, 0))
        assertThat(slotRepository.findById(past.id!!)).isPresent()
        assertThat(slotRepository.findById(future.id!!)).isEmpty()
    }

    @Test
    fun `deleting a group slot cancels every booking and refunds only paid places`() {
        val adminId = createAdmin().id!!
        val paying = createClient(adminId)
        val guest = createClient(adminId)
        val slot = createSlot(adminId, capacity = 2)
        val paid = service.adminCreateReservation(
            createAdminReq(paying.id.toString(), slot, deductCredits = true), adminId.toString()
        )
        service.adminCreateReservation(createAdminReq(guest.id.toString(), slot), adminId.toString())

        slotService.deleteSlot(slot.id!!, adminId)
        entityManager.flush()
        entityManager.clear()

        assertThat(slotRepository.findById(slot.id!!)).isEmpty
        for (client in listOf(paying, guest)) {
            assertThat(reservationRepository.findByUserId(client.id!!).single().status).isEqualTo("cancelled")
            assertThat(userRepository.findById(client.id!!).orElseThrow().credits).isEqualTo(client.credits)
        }
        val entries = creditTransactionRepository.findByUserIdOrderByCreatedAtDesc(paying.id!!)
        assertThat(entries.map { it.amount }).containsExactlyInAnyOrder(-1, 1)
        assertThat(entries.single { it.type == "refund" }.referenceId.toString()).isEqualTo(paid.id)
        assertThat(creditTransactionRepository.findByUserIdOrderByCreatedAtDesc(guest.id!!)).isEmpty()
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    fun `deleting an occupied slot does not wait on a booking holding the user lock`() {
        // Commit just the fixtures so both transactions can see them.
        val adminId = createAdmin().id!!
        val userId = createClient(adminId).id!!
        val slot = createSlot(adminId, capacity = 2)
        val reservation = reservationRepository.save(
            Reservation(
                userId = userId, slotId = slot.id, date = slot.date, startTime = slot.startTime, endTime = slot.endTime
            )
        )
        try {
            TransactionTemplate(transactionManager).executeWithoutResult {
                userRepository.findByIdForUpdate(userId)
                val deletion = CompletableFuture.runAsync { slotService.deleteSlot(slot.id!!, adminId) }
                assertThatThrownBy { deletion.get(5, TimeUnit.SECONDS) }
                    .hasCauseInstanceOf(PessimisticLockingFailureException::class.java)
                assertThat(slotRepository.findByIdForUpdate(slot.id!!)).isNotNull()
            }
            assertThat(reservationRepository.findById(reservation.id!!).orElseThrow().status).isEqualTo("confirmed")
            assertThat(creditTransactionRepository.findByUserIdOrderByCreatedAtDesc(userId)).isEmpty()
        } finally {
            reservationRepository.deleteById(reservation.id!!)
            slotRepository.deleteById(slot.id!!)
            userRepository.deleteById(userId)
            userRepository.deleteById(adminId)
        }
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    fun `calendar cleanup emails clients only after the whole update commits`() {
        val adminId = createAdmin().id!!
        val clients = List(2) { createClient(adminId) }
        val slots = listOf(7, 8).map { createSlot(adminId, start = LocalTime.of(it, 0)) }
        val reservations = slots.zip(clients) { slot, client ->
            reservationRepository.save(
                Reservation(
                    userId = client.id!!, slotId = slot.id, date = slot.date,
                    startTime = slot.startTime, endTime = slot.endTime
                )
            )
        }
        val request = UpdateAdminSettingsRequest(calendarStartHour = 12)
        val transaction = TransactionTemplate(transactionManager)
        try {
            // The earlier slot is cancelled before the later one hits the held user lock.
            transaction.executeWithoutResult {
                userRepository.findByIdForUpdate(clients[1].id!!)
                val update = CompletableFuture.runAsync { adminSettingsService.updateSettings(adminId, request) }
                assertThatThrownBy { update.get(5, TimeUnit.SECONDS) }
                    .hasCauseInstanceOf(PessimisticLockingFailureException::class.java)
            }
            verifyNoInteractions(emailService)
            assertThat(reservationRepository.findAllById(reservations.map { it.id!! }).map { it.status })
                .containsExactly("confirmed", "confirmed")

            transaction.executeWithoutResult {
                adminSettingsService.updateSettings(adminId, request)
                verifyNoInteractions(emailService)
            }
            assertThat(mockingDetails(emailService).invocations.map { it.arguments.first() })
                .containsExactlyInAnyOrder(clients[0].email, clients[1].email)
        } finally {
            reservationRepository.deleteAllById(reservations.map { it.id!! })
            slotRepository.deleteAllById(slots.map { it.id!! })
            auditLogRepository.deleteAll(auditLogRepository.findAll().filter { it.adminId == adminId })
            userRepository.deleteAllById(clients.map { it.id!! } + adminId)
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = [true, false])
    fun `admin reschedule allows multiple reservations for same client on same day`(byId: Boolean) {
        val admin = createAdmin(adjacentBookingRequired = false)
        val user = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val firstSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(9, 0))
        val existingSameDaySlot = createSlot(admin.id!!, date = date, start = LocalTime.of(11, 0))
        val targetSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(14, 0))

        val reservationToMove = service.adminCreateReservation(
            createAdminReq(user.id!!.toString(), firstSlot),
            admin.id!!.toString()
        )
        service.adminCreateReservation(
            createAdminReq(user.id!!.toString(), existingSameDaySlot),
            admin.id!!.toString()
        )

        val moved = service.adminRescheduleReservation(
            reservationId = reservationToMove.id,
            request = AdminRescheduleReservationRequest(
                targetSlotId = if (byId) targetSlot.id!!.toString() else null,
                date = date.toString(),
                startTime = targetSlot.startTime.toString(),
                endTime = targetSlot.endTime.toString(),
                createSlotIfMissing = false
            ),
            adminId = admin.id!!.toString()
        )

        assertThat(moved.slotId).isEqualTo(targetSlot.id!!.toString())
        assertThat(moved.date).isEqualTo(targetSlot.date.toString())
        assertThat(moved.startTime).isEqualTo(targetSlot.startTime.toString())
        assertThat(moved.endTime).isEqualTo(targetSlot.endTime.toString())
        assertThat(reservationRepository.findByUserId(user.id!!).filter { it.status == "confirmed" }).hasSize(2)
    }

    @Test
    fun `admin reschedule rejects target slot from another trainer`() {
        val admin = createAdmin()
        val otherAdmin = createAdmin()
        val user = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val sourceSlot = createSlot(admin.id!!, date = date, start = LocalTime.of(9, 0))
        val otherTrainerSlot = createSlot(otherAdmin.id!!, date = date, start = LocalTime.of(14, 0))
        val reservation = service.adminCreateReservation(
            createAdminReq(user.id!!.toString(), sourceSlot),
            admin.id!!.toString()
        )

        assertThrows(AccessDeniedException::class.java) {
            service.adminRescheduleReservation(
                reservationId = reservation.id,
                request = AdminRescheduleReservationRequest(
                    targetSlotId = otherTrainerSlot.id!!.toString(),
                    date = date.toString(),
                    startTime = otherTrainerSlot.startTime.toString(),
                    endTime = otherTrainerSlot.endTime.toString(),
                    createSlotIfMissing = false
                ),
                adminId = admin.id!!.toString()
            )
        }
    }

    @Test
    fun `admin reschedule creates missing target slot with source slot location pricing and capacity`() {
        val admin = createAdmin()
        val user = createClient(admin.id!!)
        val location = trainingLocationRepository.save(TestFixtures.location(adminId = admin.id))
        val pricingItem = pricingItemRepository.save(TestFixtures.pricingItem(adminId = admin.id))
        val date = LocalDate.now().plusDays(7)
        val sourceSlot = createSlot(
            adminId = admin.id!!,
            date = date,
            start = LocalTime.of(9, 0),
            capacity = 3
        ).copy(locationId = location.id)
        val savedSourceSlot = slotRepository.save(sourceSlot)
        slotPricingItemRepository.save(SlotPricingItem(slotId = savedSourceSlot.id!!, pricingItemId = pricingItem.id!!))
        val reservation = service.adminCreateReservation(
            createAdminReq(user.id!!.toString(), savedSourceSlot),
            admin.id!!.toString()
        )

        val moved = service.adminRescheduleReservation(
            reservationId = reservation.id,
            request = AdminRescheduleReservationRequest(
                date = date.toString(),
                startTime = "15:00",
                endTime = "16:00",
                createSlotIfMissing = true
            ),
            adminId = admin.id!!.toString()
        )

        val createdTargetSlot = slotRepository.findById(UUID.fromString(moved.slotId)).orElseThrow()
        assertThat(createdTargetSlot.capacity).isEqualTo(3)
        assertThat(createdTargetSlot.locationId).isEqualTo(location.id)
        assertThat(slotPricingItemRepository.findBySlotId(createdTargetSlot.id!!).map { it.pricingItemId })
            .containsExactly(pricingItem.id)
    }
}
