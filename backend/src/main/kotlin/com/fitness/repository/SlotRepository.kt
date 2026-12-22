package com.fitness.repository

import com.fitness.entity.Slot
import com.fitness.entity.SlotStatus
import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.time.LocalDate
import java.time.LocalTime
import java.util.*

@Repository
interface SlotRepository : JpaRepository<Slot, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM Slot s WHERE s.id = :id")
    fun findByIdForUpdate(id: UUID): Slot?

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
        SELECT s FROM Slot s
        WHERE s.adminId = :adminId
        AND (s.date > :today OR (s.date = :today AND s.startTime >= :now))
        AND (s.startTime < :startBoundary OR s.endTime > :endBoundary)
        ORDER BY s.date ASC, s.startTime ASC
    """)
    fun findFutureOutsideCalendarRangeForUpdate(
        adminId: UUID,
        today: LocalDate,
        now: LocalTime,
        startBoundary: LocalTime,
        endBoundary: LocalTime
    ): List<Slot>

    fun findByDateBetween(startDate: LocalDate, endDate: LocalDate): List<Slot>

    fun findByDateBetweenAndAdminId(startDate: LocalDate, endDate: LocalDate, adminId: UUID): List<Slot>

    fun findByDateBetweenAndStatus(startDate: LocalDate, endDate: LocalDate, status: SlotStatus): List<Slot>

    fun findByDateBetweenAndStatusIn(startDate: LocalDate, endDate: LocalDate, statuses: List<SlotStatus>): List<Slot>

    fun findByDateAndStartTime(date: LocalDate, startTime: LocalTime): Slot?

    // Lock on first read so a concurrent move cannot leave a stale managed slot in the transaction.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    fun findByDateAndStartTimeAndAdminId(date: LocalDate, startTime: LocalTime, adminId: UUID): Slot?

    fun findByDate(date: LocalDate): List<Slot>

    fun findByDateAndAdminId(date: LocalDate, adminId: UUID): List<Slot>

    @Query("SELECT s FROM Slot s WHERE s.date BETWEEN :startDate AND :endDate AND s.status IN ('UNLOCKED', 'RESERVED')")
    fun findUserVisibleSlots(startDate: LocalDate, endDate: LocalDate): List<Slot>

    @Modifying
    @Query("UPDATE Slot s SET s.status = :newStatus WHERE s.date BETWEEN :startDate AND :endDate AND s.status = :currentStatus")
    fun updateStatusByDateRangeAndStatus(startDate: LocalDate, endDate: LocalDate, currentStatus: SlotStatus, newStatus: SlotStatus): Int

    @Modifying
    @Query("UPDATE Slot s SET s.status = :newStatus WHERE s.date BETWEEN :startDate AND :endDate AND s.status = :currentStatus AND s.adminId = :adminId")
    fun updateStatusByDateRangeAndStatusAndAdminId(startDate: LocalDate, endDate: LocalDate, currentStatus: SlotStatus, newStatus: SlotStatus, adminId: UUID): Int

    fun countByDateBetweenAndStatus(startDate: LocalDate, endDate: LocalDate, status: SlotStatus): Long

    fun existsByDateAndStartTime(date: LocalDate, startTime: LocalTime): Boolean

    @Query("SELECT COUNT(s) > 0 FROM Slot s WHERE s.date = :date AND s.startTime < :endTime AND s.endTime > :startTime")
    fun existsOverlappingSlot(date: LocalDate, startTime: LocalTime, endTime: LocalTime): Boolean

    @Query("""
        SELECT COUNT(s) > 0 FROM Slot s
        WHERE s.adminId = :adminId
        AND s.date = :date
        AND s.startTime < :endTime
        AND s.endTime > :startTime
        AND (:excludeId IS NULL OR s.id <> :excludeId)
    """)
    fun existsOverlappingSlotForAdmin(date: LocalDate, startTime: LocalTime, endTime: LocalTime, adminId: UUID, excludeId: UUID? = null): Boolean
}
