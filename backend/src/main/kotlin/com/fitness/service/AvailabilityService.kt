package com.fitness.service

import com.fitness.dto.AdminCalendarSlotDTO
import com.fitness.dto.AvailableSlotDTO
import com.fitness.dto.PricingItemSummary
import com.fitness.entity.SlotStatus
import com.fitness.mapper.SlotMapper
import com.fitness.repository.PricingItemRepository
import com.fitness.repository.ReservationRepository
import com.fitness.repository.SlotPricingItemRepository
import com.fitness.repository.SlotRepository
import com.fitness.repository.TrainingLocationRepository
import com.fitness.repository.UserRepository
import org.springframework.stereotype.Service
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.UUID

// The calendar needs a non-null ID to display an occupied slot. Never expose another client's ID.
private const val OCCUPIED_BY_OTHER = "00000000-0000-0000-0000-000000000000"

@Service
class AvailabilityService(
    private val slotRepository: SlotRepository,
    private val reservationRepository: ReservationRepository,
    private val userRepository: UserRepository,
    private val slotMapper: SlotMapper,
    private val locationRepository: TrainingLocationRepository,
    private val slotPricingItemRepository: SlotPricingItemRepository,
    private val pricingItemRepository: PricingItemRepository,
    private val reservationPolicy: ReservationPolicyService
) {
    private fun loadPricingItemsForSlots(slotIds: List<UUID>): Map<UUID, List<PricingItemSummary>> {
        if (slotIds.isEmpty()) return emptyMap()
        val slotPricingItems = slotPricingItemRepository.findBySlotIdIn(slotIds)
        if (slotPricingItems.isEmpty()) return emptyMap()
        val pricingItemIds = slotPricingItems.map { it.pricingItemId }.distinct()
        val pricingItems = pricingItemRepository.findAllById(pricingItemIds).associateBy { it.id }
        return slotPricingItems.groupBy({ it.slotId }) { spi ->
            pricingItems[spi.pricingItemId]?.let {
                PricingItemSummary(it.id.toString(), it.nameCs, it.nameEn, it.credits)
            }
        }.mapValues { (_, values) -> values.filterNotNull() }
    }

    private fun calendarBoundaryEnd(hour: Int): LocalTime =
        if (hour >= 24) LocalTime.MAX else LocalTime.of(hour, 0)

    private fun isWithinCalendarHours(
        startTime: LocalTime,
        endTime: LocalTime,
        calendarStartHour: Int,
        calendarEndHour: Int
    ): Boolean {
        val startBoundary = LocalTime.of(calendarStartHour, 0)
        val endBoundary = calendarBoundaryEnd(calendarEndHour)
        return !startTime.isBefore(startBoundary) && !endTime.isAfter(endBoundary)
    }

    /**
     * Get slots for a specific date for user booking.
     * Only shows slots from user's trainer.
     * Returns all slots with appropriate availability status:
     * - User's own reservations (isAvailable = false)
     * - Other clients' bookings occupy the slot only when capacity is reached
     * - Past slots (isAvailable = false)
     * - Free adjacent slots when adjacent booking is enabled (isAvailable = true)
     * - Free non-adjacent slots when adjacent booking is disabled (isAvailable = true)
     * - Cancelled slots treated as available
     */
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    fun getAvailableSlots(date: LocalDate, userId: String): List<AvailableSlotDTO> {
        val now = LocalTime.now()
        val isToday = date == LocalDate.now()
        val minimumBookableStart = ReservationBookingRules.minimumClientBookingStart()

        // Get user's trainer
        val user = userRepository.findById(UUID.fromString(userId)).orElse(null)
            ?: return emptyList()
        val trainerId = user.trainerId ?: return emptyList()
        val trainer = userRepository.findById(trainerId).orElse(null)

        // Get all unlocked and reserved slots for this date from user's trainer only
        val slots = slotRepository.findByDateAndAdminId(date, trainerId)
            .filter { it.status == SlotStatus.UNLOCKED || it.status == SlotStatus.RESERVED }
            .filter {
                isWithinCalendarHours(
                    it.startTime,
                    it.endTime,
                    trainer?.calendarStartHour ?: 6,
                    trainer?.calendarEndHour ?: 22
                )
            }

        if (slots.isEmpty()) return emptyList()

        val slotIds = slots.mapNotNull { it.id }.toSet()
        val confirmedReservations = if (slotIds.isEmpty()) {
            emptyList()
        } else {
            reservationRepository.findConfirmedByDateAndSlotIdIn(date, slotIds)
        }

        val bookingsBySlot = confirmedReservations.groupBy { it.slotId }
        val adjacentRequired = trainer?.adjacentBookingRequired ?: true

        val locationIds = slots.mapNotNull { it.locationId }.toSet()
        val locationMap = if (locationIds.isNotEmpty()) {
            locationRepository.findAllById(locationIds).associateBy { it.id!! }
        } else emptyMap()
        val pricingItemsMap = loadPricingItemsForSlots(slots.mapNotNull { it.id })

        return slots.mapNotNull { slot ->
            if (adjacentRequired && !reservationPolicy.isAdjacentSlotAllowed(slot, confirmedReservations)) {
                return@mapNotNull null
            }

            val bookings = bookingsBySlot[slot.id].orEmpty()
            val isUserReservation = bookings.any { it.userId == user.id }
            val isFull = bookings.size >= slot.capacity
            val isPast = isToday && slot.startTime.plusMinutes(15) < now
            val isInsideClientLeadTime = LocalDateTime.of(date, slot.startTime).isBefore(minimumBookableStart)
            val isAvailable = slot.status == SlotStatus.UNLOCKED && !user.isBlocked &&
                !isUserReservation && !isFull && !isPast && !isInsideClientLeadTime

            val location = slot.locationId?.let { locationMap[it] }

            AvailableSlotDTO(
                slotId = slot.id.toString(),
                date = date.toString(),
                start = "${date}T${slot.startTime}",
                end = "${date}T${slot.endTime}",
                isAvailable = isAvailable,
                reservedByUserId = when {
                    isUserReservation -> userId
                    isFull -> OCCUPIED_BY_OTHER
                    else -> null
                },
                pricingItems = pricingItemsMap[slot.id] ?: emptyList(),
                locationId = slot.locationId?.toString(),
                locationName = location?.nameCs,
                locationAddress = location?.addressCs,
                locationColor = location?.color
            )
        }.sortedBy { it.start }
    }

    /**
     * Get available slots for a date range.
     */
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    fun getAvailableSlotsRange(startDate: LocalDate, endDate: LocalDate, userId: String): List<AvailableSlotDTO> {
        val allSlots = mutableListOf<AvailableSlotDTO>()
        var currentDate = startDate
        while (currentDate <= endDate) {
            allSlots.addAll(getAvailableSlots(currentDate, userId))
            currentDate = currentDate.plusDays(1)
        }
        return allSlots.sortedWith(compareBy({ it.start }))
    }

    /**
     * Get all slots for admin calendar view within a date range.
     * Shows all statuses with reservation info if reserved.
     */
    fun getAdminCalendarSlots(startDate: LocalDate, endDate: LocalDate, adminId: UUID): List<AdminCalendarSlotDTO> {
        val admin = userRepository.findById(adminId).orElse(null)
        val slots = slotRepository.findByDateBetweenAndAdminId(startDate, endDate, adminId)
            .filter {
                isWithinCalendarHours(
                    it.startTime,
                    it.endTime,
                    admin?.calendarStartHour ?: 6,
                    admin?.calendarEndHour ?: 22
                )
            }
        val reservations = reservationRepository.findByDateRangeForAdmin(startDate, endDate, adminId)
        return slotMapper.toAdminCalendarDTOBatch(slots, reservations)
    }
}
