import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { reservationApi, adminApi } from '@/services/api'
import { refreshAfterCreditChange } from './useCreditBalance'
import { useToast } from '@/components/ui/Toast'
import { useAuthStore } from '@/stores/authStore'
import type { Slot } from '@/types/api'
import { getApiErrorMessage } from '@/utils/errorUtils'

interface UseCalendarMutationsOptions {
  onUserBookingSuccess?: () => void
  onUserCancelSuccess?: () => void
  onUserCancelError?: () => void
  onAdminSlotSuccess?: () => void
  onAdminReservationSuccess?: () => void
  onAdminNoteSuccess?: (reservationId: string, note: string | null) => void
}

function refreshReservationBalance(queryClient: QueryClient, userId: string | undefined) {
  refreshAfterCreditChange(queryClient, userId).catch(() => { /* retry on next navigation */ })
}

export function useCancelReservation(options: Pick<UseCalendarMutationsOptions, 'onUserCancelSuccess' | 'onUserCancelError'>) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: reservationApi.cancel,
    onMutate: () => useAuthStore.getState().user,
    onSuccess: ({ refundAmount }, _, before) => {
      showToast('success', t('myReservations.cancelSuccess', { count: refundAmount }))
      queryClient.invalidateQueries({ queryKey: ['reservations'] })
      queryClient.invalidateQueries({ queryKey: ['myReservations'] })
      queryClient.invalidateQueries({ queryKey: ['availableSlots'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'slots'] })
      const { user, updateUser } = useAuthStore.getState()
      if (user?.role === 'client' && user === before) {
        updateUser({ ...user, credits: user.credits + refundAmount })
      }
      refreshReservationBalance(queryClient, before?.id)
      options.onUserCancelSuccess?.()
    },
    onError: (error) => {
      showToast('error', getApiErrorMessage(error, t('errors.somethingWrong')))
      options.onUserCancelError?.()
    },
  })
}

export function useCalendarMutations(options: UseCalendarMutationsOptions = {}) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const cancelReservationMutation = useCancelReservation(options)

  const invalidateCalendarQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['availableSlots'] })
    queryClient.invalidateQueries({ queryKey: ['myReservations'] })
    queryClient.invalidateQueries({ queryKey: ['admin', 'slots'] })
  }

  // User: Create reservation. Credits are *not* updated optimistically — the
  // cost depends on the pricing item which the client does not know up front.
  // We refetch the user balance on success so the UI reflects the actual
  // post-deduction amount.
  const createReservationMutation = useMutation({
    mutationFn: reservationApi.create,
    onMutate: () => useAuthStore.getState().user?.id,
    onSuccess: () => {
      showToast('success', t('reservation.success'))
      invalidateCalendarQueries()
      options.onUserBookingSuccess?.()
    },
    onError: (error: { response?: { data?: { error?: string; message?: string } } }) => {
      showToast('error', error.response?.data?.error || error.response?.data?.message || t('errors.somethingWrong'))
      queryClient.invalidateQueries({ queryKey: ['user'] })
    },
    onSettled: (_data, _error, _variables, userId) => refreshReservationBalance(queryClient, userId),
  })

  // Admin: Create slot
  const createSlotMutation = useMutation({
    mutationFn: adminApi.createSlot,
    onSuccess: () => {
      showToast('success', t('calendar.slotCreated'))
      invalidateCalendarQueries()
      options.onAdminSlotSuccess?.()
    },
    onError: (error: { response?: { data?: { error?: string } } }) => {
      showToast('error', error.response?.data?.error || t('calendar.slotCreateError'))
    },
  })

  // Admin: Update slot
  const updateSlotMutation = useMutation({
    mutationFn: ({ id, params }: { id: string; params: { status?: string; note?: string; date?: string; startTime?: string; endTime?: string; pricingItemIds?: string[]; locationId?: string | null; clearLocation?: boolean } }) =>
      adminApi.updateSlot(id, params),
    onSuccess: () => {
      showToast('success', t('calendar.slotUpdated'))
      invalidateCalendarQueries()
      options.onAdminSlotSuccess?.()
    },
    onError: () => {
      showToast('error', t('calendar.slotUpdateError'))
    },
  })

  // Admin: Delete slot
  const deleteSlotMutation = useMutation({
    mutationFn: adminApi.deleteSlot,
    onSuccess: () => {
      showToast('success', t('calendar.slotDeleted'))
      invalidateCalendarQueries()
      options.onAdminSlotSuccess?.()
    },
    onError: () => {
      showToast('error', t('calendar.slotDeleteError'))
    },
  })

  // Admin: Unlock week
  const unlockWeekMutation = useMutation({
    mutationFn: adminApi.unlockWeek,
    onSuccess: (data) => {
      showToast('success', t('calendar.unlockedSlots', { count: data.unlockedCount }))
      invalidateCalendarQueries()
    },
    onError: () => {
      showToast('error', t('calendar.unlockWeekError'))
    },
  })

  // Admin: Apply template
  const applyTemplateMutation = useMutation({
    mutationFn: ({ templateId, weekStartDate }: { templateId: string; weekStartDate: string }) =>
      adminApi.applyTemplate(templateId, weekStartDate),
    onSuccess: (data) => {
      showToast('success', t('calendar.templateApplied', { count: data.createdSlots }))
      invalidateCalendarQueries()
      options.onAdminSlotSuccess?.()
    },
    onError: () => {
      showToast('error', t('calendar.templateApplyError'))
    },
  })

  // Admin: Create reservation for user
  const adminCreateReservationMutation = useMutation({
    mutationFn: adminApi.createReservation,
    onSuccess: () => {
      showToast('success', t('calendar.reservationCreated'))
      invalidateCalendarQueries()
      options.onAdminReservationSuccess?.()
    },
    onError: (error: { response?: { data?: { error?: string } } }) => {
      showToast('error', error.response?.data?.error || t('calendar.reservationCreateError'))
    },
  })

  // Admin: Cancel reservation
  const adminCancelReservationMutation = useMutation({
    mutationFn: ({ id, refund }: { id: string; refund: boolean }) =>
      adminApi.cancelReservation(id, refund),
    onSuccess: () => {
      showToast('success', t('calendar.reservationCancelled'))
      invalidateCalendarQueries()
      options.onAdminReservationSuccess?.()
    },
    onError: () => {
      showToast('error', t('calendar.reservationCancelError'))
    },
  })

  // Admin: Update reservation note
  const updateNoteMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string | null }) =>
      adminApi.updateReservationNote(id, note),
    onSuccess: (reservation, { id, note }) => {
      const savedNote = reservation.note === undefined ? note : reservation.note
      options.onAdminNoteSuccess?.(id, savedNote)
      // Keep reopened slots current during the refetch. Previews share this key prefix.
      queryClient.setQueriesData<Slot[]>({ queryKey: ['admin', 'slots'] }, slots =>
        Array.isArray(slots)
          ? slots.map(slot => slot.reservationId === id ? { ...slot, note: savedNote } : slot)
          : undefined
      )
      showToast('success', t('calendar.noteSaved'))
      queryClient.invalidateQueries({ queryKey: ['admin', 'slots'] })
    },
    onError: () => {
      showToast('error', t('calendar.noteSaveError'))
    },
  })

  const markAttendanceMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'completed' | 'no_show' }) =>
      adminApi.markAttendance(id, status),
    onSuccess: (_, variables) => {
      showToast('success', variables.status === 'completed' ? t('attendance.markedCompleted') : t('attendance.markedNoShow'))
      invalidateCalendarQueries()
      options.onAdminReservationSuccess?.()
    },
    onError: (error: { response?: { data?: { error?: string; message?: string } } }) => {
      showToast('error', error.response?.data?.error || error.response?.data?.message || t('errors.somethingWrong'))
    },
  })

  const rescheduleReservationMutation = useMutation({
    mutationFn: ({ id, params }: { id: string; params: { targetSlotId?: string; date: string; startTime: string; endTime: string; createSlotIfMissing?: boolean } }) =>
      adminApi.rescheduleReservation(id, params),
    onSuccess: () => {
      showToast('success', t('calendar.reservationRescheduled', 'Rezervace byla přesunuta'))
      invalidateCalendarQueries()
      options.onAdminReservationSuccess?.()
    },
    onError: (error: { response?: { data?: { error?: string; message?: string } } }) => {
      showToast('error', error.response?.data?.error || error.response?.data?.message || t('calendar.reservationRescheduleError', 'Nepodařilo se přesunout rezervaci'))
    },
  })

  return {
    // User mutations
    createReservation: createReservationMutation,
    cancelReservation: cancelReservationMutation,
    // Admin mutations
    createSlot: createSlotMutation,
    updateSlot: updateSlotMutation,
    deleteSlot: deleteSlotMutation,
    unlockWeek: unlockWeekMutation,
    applyTemplate: applyTemplateMutation,
    adminCreateReservation: adminCreateReservationMutation,
    adminCancelReservation: adminCancelReservationMutation,
    updateNote: updateNoteMutation,
    markAttendance: markAttendanceMutation,
    rescheduleReservation: rescheduleReservationMutation,
  }
}
