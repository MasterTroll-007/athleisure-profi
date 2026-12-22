package com.fitness.service

import com.fitness.TestFixtures
import com.fitness.entity.Reservation
import com.fitness.entity.SlotStatus
import com.fitness.mapper.ReservationMapper
import com.fitness.repository.ReservationRepository
import com.fitness.repository.SlotRepository
import com.fitness.repository.UserRepository
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import io.mockk.verifyOrder
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.springframework.security.access.AccessDeniedException
import java.time.Instant
import java.util.Optional
import java.util.UUID

class ReservationServiceTest {
    private val reservations = mockk<ReservationRepository>()
    private val users = mockk<UserRepository>()
    private val slots = mockk<SlotRepository>()
    private val service = ReservationService(
        reservations, users, slots, mockk(), mockk(),
        ReservationMapper(users, mockk(), slots, mockk(), mockk()),
        mockk(relaxUnitFun = true),
        ReservationPolicyService(reservations, users, slots, mockk(), mockk()),
        mockk(), mockk()
    )
    private val trainerId = UUID.randomUUID()
    private val client = TestFixtures.user(trainerId = trainerId).copy(id = UUID.randomUUID())
    private val slot = TestFixtures.slot(adminId = trainerId, status = SlotStatus.RESERVED).copy(id = UUID.randomUUID())
    private val booking = Reservation(
        id = UUID.randomUUID(), userId = client.id!!, slotId = slot.id,
        date = slot.date, startTime = slot.startTime, endTime = slot.endTime
    )

    @Test
    fun `editing a note locks the booking before checking ownership and saves only the note change`() {
        val cancelled = booking.copy(status = "cancelled", cancelledAt = Instant.now())
        every { reservations.findByIdForUpdate(booking.id!!) } returns cancelled
        every { slots.findById(slot.id!!) } returns Optional.of(slot)
        every { users.findById(booking.userId) } returns Optional.of(client)
        every { reservations.save(any()) } answers { firstArg() }

        val result = service.updateReservationNote(booking.id.toString(), "Follow up", trainerId.toString())

        verifyOrder {
            reservations.findByIdForUpdate(booking.id!!)
            slots.findById(slot.id!!)
            reservations.save(cancelled.copy(note = "Follow up"))
        }
        assertThat(result.note).isEqualTo("Follow up")
        assertThat(result.status).isEqualTo("cancelled")
        assertThat(result.cancelledAt).isEqualTo(cancelled.cancelledAt.toString())
    }

    @Test
    fun `another trainer cannot edit a reservation note`() {
        every { reservations.findByIdForUpdate(booking.id!!) } returns booking
        every { slots.findById(slot.id!!) } returns Optional.of(slot)

        assertThrows(AccessDeniedException::class.java) {
            service.updateReservationNote(booking.id.toString(), "Wrong trainer", UUID.randomUUID().toString())
        }
        verify(exactly = 0) { reservations.save(any()) }
    }

    @Test
    fun `admin cancellation locks the client then the slot before ownership lookup and reopens the place`() {
        every { reservations.findByIdForUpdate(booking.id!!) } returns booking
        every { users.findByIdForUpdate(booking.userId) } returns client
        every { slots.findByIdForUpdate(slot.id!!) } returns slot
        every { slots.findById(slot.id!!) } returns Optional.of(slot)
        every { users.findById(booking.userId) } returns Optional.of(client)
        every { reservations.save(any()) } answers { firstArg() }
        every { reservations.countConfirmedByDateAndSlotId(slot.date, slot.id!!) } returns 0L
        every { slots.save(any()) } answers { firstArg() }

        val result = service.adminCancelReservation(booking.id.toString(), false, trainerId.toString())

        assertThat(result.status).isEqualTo("cancelled")
        verifyOrder {
            reservations.findByIdForUpdate(booking.id!!)
            users.findByIdForUpdate(booking.userId)
            slots.findByIdForUpdate(slot.id!!)
            slots.findById(slot.id!!)
            reservations.save(match { it.status == "cancelled" })
            slots.save(slot.copy(status = SlotStatus.UNLOCKED))
        }
        verify(exactly = 0) { users.updateCredits(any(), any()) }
    }
}
