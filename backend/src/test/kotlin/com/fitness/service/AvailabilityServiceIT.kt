package com.fitness.service

import com.fitness.IntegrationTestBase
import com.fitness.TestFixtures
import com.fitness.dto.CreateReservationRequest
import com.fitness.dto.UpdateSlotRequest
import com.fitness.entity.Reservation
import com.fitness.entity.Slot
import com.fitness.entity.SlotStatus
import com.fitness.entity.User
import com.fitness.repository.ReservationRepository
import com.fitness.repository.SlotRepository
import com.fitness.repository.UserRepository
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.context.bean.override.mockito.MockitoBean
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.util.UUID

class AvailabilityServiceIT : IntegrationTestBase() {

    @Autowired private lateinit var availabilityService: AvailabilityService
    @Autowired private lateinit var reservationService: ReservationService
    @Autowired private lateinit var slotService: SlotService
    @Autowired private lateinit var userRepository: UserRepository
    @Autowired private lateinit var slotRepository: SlotRepository
    @Autowired private lateinit var reservationRepository: ReservationRepository
    @MockitoBean private lateinit var emailService: EmailService

    private fun createAdmin(
        adjacentBookingRequired: Boolean = true,
        calendarStartHour: Int = 6,
        calendarEndHour: Int = 22
    ): User =
        userRepository.save(
            TestFixtures.adminUser().copy(
                adjacentBookingRequired = adjacentBookingRequired,
                calendarStartHour = calendarStartHour,
                calendarEndHour = calendarEndHour
            )
        )

    private fun createClient(adminId: UUID): User =
        userRepository.save(TestFixtures.user(trainerId = adminId))

    private fun createSlot(adminId: UUID, date: LocalDate, start: LocalTime, status: SlotStatus = SlotStatus.UNLOCKED): Slot =
        slotRepository.save(TestFixtures.slot(date = date, start = start, status = status, adminId = adminId))

    private fun reserveSlot(user: User, slot: Slot, status: String = "confirmed") {
        reservationRepository.save(
            Reservation(
                userId = user.id!!,
                slotId = slot.id!!,
                date = slot.date,
                startTime = slot.startTime,
                endTime = slot.endTime,
                status = status,
                creditsUsed = 1
            )
        )
    }

    private fun soonStartWithinClientLeadTime(): LocalDateTime {
        val now = LocalDateTime.now(ReservationBookingRules.BOOKING_ZONE)
        return generateSequence(1L) { it + 1 }
            .take(ReservationBookingRules.MIN_CLIENT_BOOKING_LEAD_HOURS.toInt() - 1)
            .map { now.plusHours(it).truncatedTo(ChronoUnit.MINUTES) }
            .first { !it.toLocalTime().isAfter(LocalTime.of(22, 30)) }
    }

    @Test
    fun `group availability recognizes every participant and lets another client book the last place`() {
        val adminId = createAdmin().id!!
        val first = createClient(adminId)
        val second = createClient(adminId)
        val last = createClient(adminId)
        val viewer = createClient(adminId)
        val slot = slotRepository.save(TestFixtures.slot(adminId = adminId, capacity = 3))
        reserveSlot(first, slot)
        reserveSlot(second, slot)
        reserveSlot(last, slot, "cancelled")

        fun availability(client: User) =
            availabilityService.getAvailableSlotsRange(slot.date, slot.date, client.id.toString()).single()

        for (participant in listOf(first, second)) {
            val own = availability(participant)
            assertThat(own.isAvailable).isFalse()
            assertThat(own.reservedByUserId).isEqualTo(participant.id.toString())
        }
        val open = availability(last)
        assertThat(open.isAvailable).isTrue()
        assertThat(open.reservedByUserId).isNull()
        val blocked = userRepository.save(TestFixtures.user(trainerId = adminId, isBlocked = true))
        assertThat(availability(blocked).isAvailable).isFalse()

        reservationService.createReservation(
            last.id.toString(),
            CreateReservationRequest(
                slotId = open.slotId, date = open.date,
                startTime = slot.startTime.toString(), endTime = slot.endTime.toString()
            )
        )
        val full = availability(viewer)
        assertThat(full.isAvailable).isFalse()
        assertThat(full.reservedByUserId).isEqualTo("00000000-0000-0000-0000-000000000000")
        assertThat(availability(first).reservedByUserId).isEqualTo(first.id.toString())
    }

    @Test
    fun `partial groups still respect lead time and blocked slots stay hidden`() {
        val adminId = createAdmin(calendarStartHour = 0, calendarEndHour = 24).id!!
        val client = createClient(adminId)
        val soon = soonStartWithinClientLeadTime()
        val group = slotRepository.save(
            TestFixtures.slot(date = soon.toLocalDate(), start = soon.toLocalTime(), adminId = adminId, capacity = 2)
        )
        reserveSlot(createClient(adminId), group)
        createSlot(adminId, group.date, group.endTime, SlotStatus.BLOCKED)

        val visible = availabilityService.getAvailableSlots(group.date, client.id.toString()).single()
        assertThat(visible.slotId).isEqualTo(group.id.toString())
        assertThat(visible.isAvailable).isFalse()
        assertThat(visible.reservedByUserId).isNull()
    }

    @Test
    fun `disabled adjacent booking returns non adjacent free slots`() {
        val admin = createAdmin(adjacentBookingRequired = false)
        val client = createClient(admin.id!!)
        val otherClient = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val beforeReserved = createSlot(admin.id!!, date, LocalTime.of(9, 0))
        val reserved = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)
        val nonAdjacent = createSlot(admin.id!!, date, LocalTime.of(13, 0))
        reserveSlot(otherClient, reserved)

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(
            beforeReserved.id.toString(),
            reserved.id.toString(),
            nonAdjacent.id.toString()
        )
        assertThat(slots.first { it.slotId == nonAdjacent.id.toString() }.isAvailable).isTrue()
    }

    @Test
    fun `client availability marks slots inside 12 hour lead time unavailable`() {
        val admin = createAdmin(adjacentBookingRequired = false, calendarStartHour = 0, calendarEndHour = 24)
        val client = createClient(admin.id!!)
        val startsAt = soonStartWithinClientLeadTime()
        val slot = createSlot(admin.id!!, startsAt.toLocalDate(), startsAt.toLocalTime())

        val slots = availabilityService.getAvailableSlots(startsAt.toLocalDate(), client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(slot.id.toString())
        assertThat(slots.first { it.slotId == slot.id.toString() }.isAvailable).isFalse()
    }

    @Test
    fun `disabled adjacent booking keeps free slots visible after user's reservation`() {
        val admin = createAdmin(adjacentBookingRequired = false)
        val client = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val reserved = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)
        val nonAdjacent = createSlot(admin.id!!, date, LocalTime.of(13, 0))
        reserveSlot(client, reserved)

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(nonAdjacent.id.toString())
        assertThat(slots.first { it.slotId == nonAdjacent.id.toString() }.isAvailable).isTrue()
    }

    @Test
    fun `enabled adjacent booking keeps adjacent free slots visible after user's reservation`() {
        val admin = createAdmin(adjacentBookingRequired = true)
        val client = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val reserved = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)
        val adjacent = createSlot(admin.id!!, date, LocalTime.of(11, 0))
        val nonAdjacent = createSlot(admin.id!!, date, LocalTime.of(13, 0))
        reserveSlot(client, reserved)

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(adjacent.id.toString())
        assertThat(slots.first { it.slotId == adjacent.id.toString() }.isAvailable).isTrue()
        assertThat(slots.map { it.slotId }).doesNotContain(nonAdjacent.id.toString())
    }

    @Test
    fun `enabled adjacent booking hides non adjacent free slots`() {
        val admin = createAdmin(adjacentBookingRequired = true)
        val client = createClient(admin.id!!)
        val otherClient = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val beforeReserved = createSlot(admin.id!!, date, LocalTime.of(9, 0))
        val reserved = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)
        val nonAdjacent = createSlot(admin.id!!, date, LocalTime.of(13, 0))
        reserveSlot(otherClient, reserved)

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(
            beforeReserved.id.toString(),
            reserved.id.toString()
        )
        assertThat(slots.map { it.slotId }).doesNotContain(nonAdjacent.id.toString())
    }

    @Test
    fun `adjacent booking ignores reservations from other trainers`() {
        val admin = createAdmin(adjacentBookingRequired = true)
        val client = createClient(admin.id!!)
        val otherAdmin = createAdmin(adjacentBookingRequired = true)
        val otherClient = createClient(otherAdmin.id!!)
        val date = LocalDate.now().plusDays(7)
        val trainerSlot = createSlot(admin.id!!, date, LocalTime.of(13, 0))
        val otherTrainerReserved = createSlot(otherAdmin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)
        reserveSlot(otherClient, otherTrainerReserved)

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(trainerSlot.id.toString())
        assertThat(slots.first { it.slotId == trainerSlot.id.toString() }.isAvailable).isTrue()
    }

    @Test
    fun `admin calendar returns only slots for the authenticated trainer`() {
        val admin = createAdmin(calendarStartHour = 10, calendarEndHour = 21)
        val otherAdmin = createAdmin()
        val date = LocalDate.now().plusDays(7)
        val trainerSlot = createSlot(admin.id!!, date, LocalTime.of(10, 0))
        val outsideRangeSlot = createSlot(admin.id!!, date, LocalTime.of(8, 0))
        val otherTrainerSlot = createSlot(otherAdmin.id!!, date, LocalTime.of(10, 0))

        val slots = availabilityService.getAdminCalendarSlots(date, date, admin.id!!)

        assertThat(slots.map { it.slotId }).contains(trainerSlot.id.toString())
        assertThat(slots.map { it.slotId }).doesNotContain(outsideRangeSlot.id.toString())
        assertThat(slots.map { it.slotId }).doesNotContain(otherTrainerSlot.id.toString())
    }

    @Test
    fun `admin slot list treats reserved slot without active reservation as unlocked`() {
        val admin = createAdmin()
        val date = LocalDate.now().plusDays(7)
        val staleReserved = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.RESERVED)

        val slots = slotService.getSlots(date, date, admin.id!!)

        assertThat(slots.first { it.id == staleReserved.id.toString() }.status).isEqualTo("unlocked")
    }

    @Test
    fun `admin slot list keeps most recently cancelled user on cancelled slot`() {
        val admin = createAdmin()
        val firstClient = userRepository.save(
            TestFixtures.user(trainerId = admin.id!!).copy(firstName = "First", lastName = "Client")
        )
        val lastClient = userRepository.save(
            TestFixtures.user(trainerId = admin.id!!).copy(firstName = "Last", lastName = "Client")
        )
        val date = LocalDate.now().plusDays(7)
        val slot = createSlot(admin.id!!, date, LocalTime.of(10, 0))
        val firstCancelledAt = Instant.parse("2026-01-01T10:00:00Z")
        val lastCancelledAt = Instant.parse("2026-01-01T11:00:00Z")

        reservationRepository.save(
            Reservation(
                userId = firstClient.id!!,
                slotId = slot.id!!,
                date = slot.date,
                startTime = slot.startTime,
                endTime = slot.endTime,
                status = "cancelled",
                cancelledAt = firstCancelledAt
            )
        )
        val lastReservation = reservationRepository.save(
            Reservation(
                userId = lastClient.id!!,
                slotId = slot.id!!,
                date = slot.date,
                startTime = slot.startTime,
                endTime = slot.endTime,
                status = "cancelled",
                cancelledAt = lastCancelledAt
            )
        )

        val slots = slotService.getSlots(date, date, admin.id!!)
        val cancelledSlot = slots.first { it.id == slot.id.toString() }

        assertThat(cancelledSlot.status).isEqualTo("cancelled")
        assertThat(cancelledSlot.reservationId).isEqualTo(lastReservation.id.toString())
        assertThat(cancelledSlot.assignedUserId).isEqualTo(lastClient.id.toString())
        assertThat(cancelledSlot.assignedUserName).isEqualTo("Client\nLast")
        assertThat(cancelledSlot.cancelledAt).isEqualTo(lastCancelledAt.toString())
    }

    @Test
    fun `admin slot list lets manual locked status override cancelled reservation history`() {
        val admin = createAdmin()
        val client = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val slot = createSlot(admin.id!!, date, LocalTime.of(10, 0), SlotStatus.LOCKED)
        val cancelledAt = Instant.parse("2026-01-01T10:00:00Z")

        reservationRepository.save(
            Reservation(
                userId = client.id!!,
                slotId = slot.id!!,
                date = slot.date,
                startTime = slot.startTime,
                endTime = slot.endTime,
                status = "cancelled",
                cancelledAt = cancelledAt
            )
        )

        val slots = slotService.getSlots(date, date, admin.id!!)
        val lockedSlot = slots.first { it.id == slot.id.toString() }

        assertThat(lockedSlot.status).isEqualTo("locked")
        assertThat(lockedSlot.reservationId).isNotNull()
        assertThat(lockedSlot.cancelledAt).isEqualTo(cancelledAt.toString())
    }

    @Test
    fun `admin cannot change the date or either time of a partially booked slot`() {
        val adminId = createAdmin().id!!
        val slot = slotRepository.save(TestFixtures.slot(adminId = adminId, capacity = 2))
        reserveSlot(createClient(adminId), slot)
        val original = slot.copy()

        for (request in listOf(
            UpdateSlotRequest(date = slot.date.plusDays(1).toString()),
            UpdateSlotRequest(startTime = "10:15"),
            UpdateSlotRequest(endTime = "11:15", note = "Should not be saved")
        )) {
            assertThatThrownBy { slotService.updateSlot(slot.id!!, request, adminId) }
                .isInstanceOf(IllegalArgumentException::class.java)
                .hasMessageContaining("reservation")
            assertThat(slot).isEqualTo(original)
        }
    }

    @Test
    fun `admin can edit metadata with unchanged times and move a free slot`() {
        val adminId = createAdmin().id!!
        val booked = slotRepository.save(TestFixtures.slot(adminId = adminId, status = SlotStatus.RESERVED))
        reserveSlot(createClient(adminId), booked)
        val updated = slotService.updateSlot(
            booked.id!!,
            UpdateSlotRequest(date = booked.date.toString(), startTime = "10:00", endTime = "11:00", note = "Updated"),
            adminId
        )
        assertThat(updated.note).isEqualTo("Updated")
        assertThat(updated.currentBookings).isEqualTo(1)

        val free = createSlot(adminId, booked.date, LocalTime.of(12, 0))
        reserveSlot(createClient(adminId), free, "cancelled")
        val targetDate = booked.date.plusDays(1)
        val otherAdminId = createAdmin().id!!
        val otherSlot = createSlot(otherAdminId, targetDate, LocalTime.of(14, 0))
        reserveSlot(createClient(otherAdminId), otherSlot)
        val moved = slotService.updateSlot(
            free.id!!, UpdateSlotRequest(date = targetDate.toString(), startTime = "14:00", endTime = "14:45"), adminId
        )
        assertThat(moved.reservationId).isNull()
        assertThat(moved.date).isEqualTo(targetDate.toString())
        assertThat(moved.startTime).isEqualTo("14:00")
        assertThat(moved.endTime).isEqualTo("14:45")
        assertThat(moved.durationMinutes).isEqualTo(45)
    }

    @ParameterizedTest
    @ValueSource(strings = ["completed", "no_show"])
    fun `recorded attendance prevents moving the slot`(status: String) {
        val adminId = createAdmin().id!!
        val slot = slotRepository.save(TestFixtures.slot(adminId = adminId, date = LocalDate.now().minusDays(1)))
        reserveSlot(createClient(adminId), slot, status)
        assertThatThrownBy { slotService.updateSlot(slot.id!!, UpdateSlotRequest(endTime = "11:15"), adminId) }
            .isInstanceOf(IllegalArgumentException::class.java)
            .hasMessageContaining("reservation")
    }

    @Test
    fun `admin can delete slot with cancelled reservation history`() {
        val admin = createAdmin()
        val client = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val slot = createSlot(admin.id!!, date, LocalTime.of(10, 0))
        val reservation = reservationRepository.save(
            Reservation(
                userId = client.id!!,
                slotId = slot.id!!,
                date = slot.date,
                startTime = slot.startTime,
                endTime = slot.endTime,
                status = "cancelled",
                cancelledAt = Instant.parse("2026-01-01T10:00:00Z")
            )
        )

        slotService.deleteSlot(slot.id!!, admin.id!!)

        assertThat(slotRepository.findById(slot.id!!)).isEmpty
        assertThat(reservationRepository.findById(reservation.id!!)).isPresent
    }

    @Test
    fun `client availability follows trainer calendar hours`() {
        val admin = createAdmin(adjacentBookingRequired = false, calendarStartHour = 10, calendarEndHour = 21)
        val client = createClient(admin.id!!)
        val date = LocalDate.now().plusDays(7)
        val visibleSlot = createSlot(admin.id!!, date, LocalTime.of(10, 0))
        val hiddenSlot = createSlot(admin.id!!, date, LocalTime.of(8, 0))

        val slots = availabilityService.getAvailableSlots(date, client.id!!.toString())

        assertThat(slots.map { it.slotId }).contains(visibleSlot.id.toString())
        assertThat(slots.map { it.slotId }).doesNotContain(hiddenSlot.id.toString())
    }
}
