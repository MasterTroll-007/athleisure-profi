import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Dumbbell, Lock, MapPin, Pencil, Unlock, UserMinus, UserPlus, X } from 'lucide-react'
import { Modal, Button, Badge, DatePicker, DurationPicker, TimePicker, Select, Textarea } from '@/components/ui'
import { WorkoutLogModal } from './WorkoutLogModal'
import { TrainingTypeAccordion } from './TrainingTypeAccordion'
import { WorkoutExerciseSummaryTable } from '@/components/workouts/WorkoutExerciseSummaryTable'
import { adminApi, locationsApi } from '@/services/api'
import { hasActiveBooking } from '@/utils/reservation'
import type { Slot, User, PricingItem } from '@/types/api'

const SLOT_DURATION_MAX_MINUTES = 480

interface AdminSlotDetailModalProps {
  isOpen: boolean
  slot: Slot | null
  // Note editing
  noteText: string
  isEditingNote: boolean
  onNoteChange: (note: string) => void
  onStartEditNote: () => void
  onCancelEditNote: () => void
  onSaveNote: () => void
  isNoteSaving: boolean
  // User selection
  selectedUser: User | null
  deductCredits: boolean
  reservationPricingItemId: string | null
  onDeductCreditsChange: (value: boolean) => void
  onReservationPricingItemIdChange: (id: string | null) => void
  onClearUser: () => void
  onOpenUserSearch: () => void
  // Actions
  onUnlockSlot: () => void
  onLockSlot: () => void
  onDeleteSlot: () => void
  onCreateReservation: () => void
  onOpenCancelConfirm: (withRefund: boolean) => void
  // Slot in-place edit
  isEditingSlot: boolean
  editDate: string
  editTime: string
  editDuration: number
  editLocationId: string | null
  editPricingItemIds: string[]
  pricingItems?: PricingItem[]
  onStartEditSlot: () => void
  onCancelEditSlot: () => void
  onSaveSlotEdit: () => void
  isRescheduling: boolean
  rescheduleDate: string
  rescheduleTime: string
  rescheduleDuration: number
  onStartReschedule: () => void
  onCancelReschedule: () => void
  onSaveReschedule: (reservationId: string) => void
  onRescheduleDateChange: (date: string) => void
  onRescheduleTimeChange: (time: string) => void
  onRescheduleDurationChange: (duration: number) => void
  onEditDateChange: (date: string) => void
  onEditTimeChange: (time: string) => void
  onEditDurationChange: (duration: number) => void
  onEditLocationIdChange: (id: string | null) => void
  onEditPricingItemIdsChange: (ids: string[]) => void
  // Loading states
  isUpdating: boolean
  isDeleting: boolean
  isCreatingReservation: boolean
  isReschedulingReservation: boolean
  // Cancel confirmation
  showCancelConfirm: boolean
  cancelWithRefund: boolean
  onCloseCancelConfirm: () => void
  onConfirmCancel: () => void
  isCancelling: boolean
  // Modal close
  onClose: () => void
  isObscured?: boolean
}

export function AdminSlotDetailModal({
  isOpen,
  slot,
  noteText,
  isEditingNote,
  onNoteChange,
  onStartEditNote,
  onCancelEditNote,
  onSaveNote,
  isNoteSaving,
  selectedUser,
  deductCredits,
  reservationPricingItemId,
  onDeductCreditsChange,
  onReservationPricingItemIdChange,
  onClearUser,
  onOpenUserSearch,
  onUnlockSlot,
  onLockSlot,
  onDeleteSlot,
  onCreateReservation,
  onOpenCancelConfirm,
  isEditingSlot,
  editDate,
  editTime,
  editDuration,
  editLocationId,
  editPricingItemIds,
  pricingItems,
  onStartEditSlot,
  onCancelEditSlot,
  onSaveSlotEdit,
  isRescheduling,
  rescheduleDate,
  rescheduleTime,
  rescheduleDuration,
  onStartReschedule,
  onCancelReschedule,
  onSaveReschedule,
  onRescheduleDateChange,
  onRescheduleTimeChange,
  onRescheduleDurationChange,
  onEditDateChange,
  onEditTimeChange,
  onEditDurationChange,
  onEditLocationIdChange,
  onEditPricingItemIdsChange,
  isUpdating,
  isDeleting,
  isCreatingReservation,
  isReschedulingReservation,
  showCancelConfirm,
  cancelWithRefund,
  onCloseCancelConfirm,
  onConfirmCancel,
  isCancelling,
  onClose,
  isObscured = false,
}: AdminSlotDetailModalProps) {
  const { t, i18n } = useTranslation()
  const [isWorkoutLogOpen, setIsWorkoutLogOpen] = useState(false)
  const [moveReservationId, setMoveReservationId] = useState<string | null>(null)

  const formatSlotTime = (time: string) => time.substring(0, 5)

  const activePricingItems = pricingItems?.filter((p) => p.isActive) || []
  const { data: locations } = useQuery({
    queryKey: ['admin', 'locations'],
    queryFn: locationsApi.listAdmin,
    enabled: isOpen && isEditingSlot,
  })
  const activeLocations = locations?.filter((l) => l.isActive) || []
  const reservationId = slot?.status === 'reserved' ? slot.reservationId : null
  const hasActiveReservation = !!slot && hasActiveBooking(slot)

  // The slot summary can include completed bookings. Only the preview lists
  // confirmed reservations by slot ID, including every group participant.
  const { data: preview, isFetching, isError } = useQuery({
    queryKey: ['admin', 'slots', 'cancellation-preview', slot?.id],
    queryFn: () => adminApi.getSlotCancellationPreview(slot!.id),
    enabled: isOpen && hasActiveReservation,
    gcTime: 0,
  })
  const participants = preview && preview.slotId === slot?.id && !isFetching && !isError
    ? preview.affectedReservations
    : []
  const selectedBooking = participants.find(booking =>
    booking.reservationId === moveReservationId && (booking.userName || booking.userEmail)
  )

  const { data: workoutLog } = useQuery({
    queryKey: ['admin', 'reservation', reservationId, 'workout'],
    queryFn: () => adminApi.getWorkoutLog(reservationId!),
    enabled: isOpen && !!reservationId,
  })
  const workoutExerciseCount = workoutLog?.exercises?.filter((exercise) => exercise.name.trim().length > 0).length ?? 0
  const workoutHasContent = workoutExerciseCount > 0 || !!workoutLog?.notes?.trim()

  const displayStatus = slot?.status === 'reserved' && !hasActiveReservation ? 'unlocked' : slot?.status
  // Cancelled slots keep the cancelled reservation context, but the slot
  // itself is free again and must remain editable. A stale "reserved" slot
  // without an active reservation is treated the same way.
  const canEdit = !!slot && (
    slot.status === 'locked' ||
    slot.status === 'unlocked' ||
    slot.status === 'cancelled' ||
    (slot.status === 'reserved' && !hasActiveReservation)
  )

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('calendar.slotDetail')}
      size="md"
      isObscured={isObscured || (isWorkoutLogOpen && !!reservationId)}
    >
      {slot && (
        <div className="space-y-4">
          {/* Partially booked groups can still change location and pricing. */}
          {isEditingSlot && canEdit ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <DatePicker label={t('calendar.date')} value={editDate} onChange={onEditDateChange} disabled={hasActiveReservation} />
                <TimePicker label={t('calendar.time')} value={editTime} onChange={onEditTimeChange} disabled={hasActiveReservation} />
              </div>
              <DurationPicker
                label={t('calendar.duration')}
                value={editDuration}
                onChange={onEditDurationChange}
                disabled={hasActiveReservation}
                min={15}
                max={SLOT_DURATION_MAX_MINUTES}
                minuteStep={15}
              />
              {activeLocations.length > 0 && (
                <Select
                  label={t('admin.locations.label')}
                  value={editLocationId ?? ''}
                  onChange={(e) => onEditLocationIdChange(e.target.value === '' ? null : e.target.value)}
                >
                  <option value="">{t('admin.locations.selectPlaceholder')}</option>
                  {activeLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.nameCs}</option>
                  ))}
                </Select>
              )}
              {activePricingItems.length > 0 && (
                <TrainingTypeAccordion
                  items={activePricingItems}
                  selectedIds={editPricingItemIds}
                  onSelectedIdsChange={onEditPricingItemIdsChange}
                />
              )}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row">
                <Button variant="secondary" className="flex-1" onClick={onCancelEditSlot}>
                  {t('common.cancel')}
                </Button>
                <Button className="flex-1" onClick={onSaveSlotEdit} isLoading={isUpdating}>
                  {t('common.save')}
                </Button>
              </div>
            </>
          ) : (
            <>
              {/* Date and time */}
              <div>
                <p className="text-sm text-neutral-500 dark:text-neutral-400">{t('calendar.dateAndTime')}</p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {new Date(slot.date).toLocaleDateString(i18n.language, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </p>
                <p className="font-mono text-neutral-900 dark:text-white">
                  {formatSlotTime(slot.startTime)} - {formatSlotTime(slot.endTime)}
                </p>
              </div>

              {/* Location */}
              {slot.locationName && (
                <div>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">{t('admin.locations.label')}</p>
                  <div className="flex items-start gap-2">
                    <span
                      className="inline-flex items-center justify-center w-8 h-8 rounded-full flex-shrink-0 mt-0.5"
                      style={{ backgroundColor: slot.locationColor || '#9CA3AF' }}
                    >
                      <MapPin size={16} className="text-white" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-neutral-900 dark:text-white">{slot.locationName}</p>
                      {slot.locationAddress && (
                        <p className="text-sm text-neutral-600 dark:text-neutral-300 whitespace-pre-line">
                          {slot.locationAddress}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Pricing items summary */}
              {slot.pricingItems && slot.pricingItems.length > 0 && (
                <TrainingTypeAccordion
                  items={slot.pricingItems}
                  selectedIds={slot.pricingItems.map((item) => item.id)}
                  readOnly
                />
              )}

              {/* Status */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">{t('calendar.status')}</p>
                  <Badge
                    variant={
                      displayStatus === 'reserved'
                        ? 'primary'
                        : displayStatus === 'cancelled'
                          ? 'danger'
                          : displayStatus === 'locked'
                            ? 'default'
                            : 'success'
                    }
                  >
                    {displayStatus === 'reserved'
                      ? t('calendar.reserved')
                      : displayStatus === 'cancelled'
                        ? t('calendar.cancelled')
                        : displayStatus === 'locked'
                          ? t('calendar.locked')
                          : t('calendar.available')}
                  </Badge>
                </div>
                {canEdit && !isRescheduling && (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Pencil size={14} />}
                    onClick={onStartEditSlot}
                  >
                    {t('common.edit')}
                  </Button>
                )}
              </div>
            </>
          )}

          {!isEditingSlot && hasActiveReservation && (
            <>
              {participants.length === 0 && (
                <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">
                  {isFetching ? t('common.loading') : isError ? t('calendar.rescheduleLoadError') : t('calendar.noConfirmedReservations')}
                </p>
              )}
              {isRescheduling ? (
                <div className="space-y-3 p-3 rounded-lg bg-neutral-50 dark:bg-dark-surface border border-neutral-200 dark:border-neutral-700">
                  <fieldset className="min-w-0 space-y-2" disabled={isReschedulingReservation}>
                    <legend className="text-sm font-medium">{t('calendar.rescheduleParticipant')}</legend>
                    {participants.map(booking => (
                      <label key={booking.reservationId} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="rescheduleParticipant"
                          disabled={!booking.userName && !booking.userEmail}
                          checked={booking === selectedBooking}
                          onChange={() => setMoveReservationId(booking.reservationId)}
                        />
                        <span className="break-all">
                          {booking.userName || booking.userEmail || t('calendar.unknown')}
                          {booking.userName && booking.userEmail && booking.userName !== booking.userEmail && ` (${booking.userEmail})`}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="grid grid-cols-2 gap-3">
                    <DatePicker label={t('calendar.date')} value={rescheduleDate} onChange={onRescheduleDateChange} />
                    <TimePicker label={t('calendar.time')} value={rescheduleTime} onChange={onRescheduleTimeChange} />
                  </div>
                  <DurationPicker
                    label={t('calendar.duration')}
                    value={rescheduleDuration}
                    onChange={onRescheduleDurationChange}
                    min={15}
                    max={SLOT_DURATION_MAX_MINUTES}
                    minuteStep={15}
                  />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {t('calendar.rescheduleCreatesSlot', 'Pokud v cílovém čase není slot, vytvoří se automaticky podle původního slotu.')}
                  </p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <Button variant="secondary" className="flex-1" onClick={onCancelReschedule} disabled={isReschedulingReservation}>
                      {t('common.cancel')}
                    </Button>
                    <Button
                      className="flex-1"
                      disabled={!selectedBooking}
                      onClick={() => selectedBooking && onSaveReschedule(selectedBooking.reservationId)}
                      isLoading={isReschedulingReservation}
                    >
                      {t('common.save')}
                    </Button>
                  </div>
                </div>
              ) : participants.length > 0 && (
                <Button
                  className="w-full"
                  onClick={() => {
                    setMoveReservationId(participants.length === 1 ? participants[0].reservationId : null)
                    onStartReschedule()
                  }}
                >
                  {t('calendar.rescheduleReservation')}
                </Button>
              )}
            </>
          )}

          {/* Reserved slot section */}
          {!isEditingSlot && !isRescheduling && slot.status === 'reserved' && slot.reservationId && (
            <>
              <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20">
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">
                  {t('calendar.reservationInfo')}
                </p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {slot.assignedUserName || slot.assignedUserEmail || t('calendar.unknown')}
                </p>
                {slot.assignedUserName && slot.assignedUserEmail && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-300">{slot.assignedUserEmail}</p>
                )}
              </div>

              {/* Note section */}
              <div>
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">{t('calendar.note')}</p>
                {isEditingNote ? (
                  <div className="space-y-2">
                    <Textarea
                      value={noteText}
                      disabled={isNoteSaving}
                      onChange={(e) => onNoteChange(e.target.value)}
                      placeholder={t('calendar.writeNote')}
                      className="resize-none"
                      rows={3}
                    />
                    <div className="flex flex-col-reverse gap-2 sm:flex-row">
                      <Button variant="secondary" size="sm" className="flex-1" onClick={onCancelEditNote} disabled={isNoteSaving}>
                        {t('common.cancel')}
                      </Button>
                      <Button size="sm" className="flex-1" onClick={onSaveNote} isLoading={isNoteSaving}>
                        {t('common.save')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={onStartEditNote}
                    className="p-2 rounded-lg bg-neutral-50 dark:bg-dark-surface border border-neutral-200 dark:border-neutral-700 cursor-pointer hover:bg-neutral-100 dark:hover:bg-dark-surfaceHover min-h-[60px]"
                  >
                    {slot.note ? (
                      <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                        {slot.note}
                      </p>
                    ) : (
                      <p className="text-sm text-neutral-400 italic">{t('calendar.clickToAddNote')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Workout log preview */}
              <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.04] p-3 sm:p-4 md:p-5">
                <div className="flex items-start justify-between gap-3 sm:gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 dark:text-white">
                      {t('workouts.title')}
                    </p>
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                      {workoutHasContent
                        ? t('workouts.exerciseCount', { count: workoutExerciseCount })
                        : t('workouts.emptyPreview')}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Dumbbell size={14} />}
                    onClick={() => setIsWorkoutLogOpen(true)}
                  >
                    {t('workouts.openLog')}
                  </Button>
                </div>

                {workoutHasContent && (
                  <div className="space-y-3">
                    <WorkoutExerciseSummaryTable exercises={workoutLog?.exercises ?? []} maxRows={3} />
                    {workoutLog?.notes && (
                      <p className="line-clamp-2 rounded-md bg-black/5 px-3 py-2 text-sm text-neutral-600 dark:bg-white/[0.03] dark:text-neutral-300 sm:px-4">
                        {workoutLog.notes}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Cancel actions */}
              <div className="pt-2 space-y-2">
                <Button
                  className="w-full"
                  variant="danger"
                  leftIcon={<UserMinus size={18} />}
                  onClick={() => onOpenCancelConfirm(true)}
                >
                  {t('calendar.cancelWithRefund')}
                </Button>
                <Button className="w-full" variant="secondary" onClick={() => onOpenCancelConfirm(false)}>
                  {t('calendar.cancelWithoutRefund')}
                </Button>
              </div>
            </>
          )}

          {/* Cancelled slot section */}
          {!isEditingSlot && slot.status === 'cancelled' && (
            <>
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20">
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">
                  {t('calendar.cancelledReservation')}
                </p>
                <p className="font-medium text-neutral-900 dark:text-white">
                  {slot.assignedUserName || slot.assignedUserEmail || t('calendar.unknown')}
                </p>
                {slot.assignedUserName && slot.assignedUserEmail && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-300">{slot.assignedUserEmail}</p>
                )}
                {slot.cancelledAt && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                    {t('calendar.cancelledAt')}: {new Date(slot.cancelledAt).toLocaleString(i18n.language)}
                  </p>
                )}
              </div>

            </>
          )}

          {/* Bookable slot actions */}
          {!isEditingSlot && !isRescheduling && canEdit && (
            <div className="pt-2 space-y-3">
              {selectedUser ? (
                <>
                  <div className="p-3 rounded-lg bg-green-50 dark:bg-green-900/20 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-neutral-900 dark:text-white">
                        {selectedUser.firstName} {selectedUser.lastName}
                      </p>
                      <p className="text-sm text-neutral-600 dark:text-neutral-300">{selectedUser.email}</p>
                      <p className="text-xs text-neutral-500">{t('nav.credits')}: {selectedUser.credits}</p>
                    </div>
                    <button
                      onClick={onClearUser}
                      className="p-1 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  {slot.pricingItems.length > 0 && (
                    <TrainingTypeAccordion
                      items={slot.pricingItems}
                      selectedIds={reservationPricingItemId ? [reservationPricingItemId] : []}
                      onSelectedIdsChange={(ids) => onReservationPricingItemIdChange(ids[0] ?? null)}
                      selectionMode="single"
                      readOnly={slot.pricingItems.length === 1}
                      defaultOpen={!reservationPricingItemId && slot.pricingItems.length > 1}
                    />
                  )}
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deductCredits}
                      onChange={(e) => onDeductCreditsChange(e.target.checked)}
                      className="w-4 h-4 rounded border-neutral-300 text-primary-500 focus:ring-primary-500"
                    />
                    <span className="text-sm text-neutral-700 dark:text-neutral-300">
                      {t('calendar.deductCredit', { available: selectedUser.credits })}
                    </span>
                  </label>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <Button variant="secondary" className="flex-1" onClick={onClearUser}>
                      {t('calendar.change')}
                    </Button>
                    <Button
                      className="flex-1"
                      onClick={onCreateReservation}
                      isLoading={isCreatingReservation}
                      disabled={slot.pricingItems.length > 0 && !reservationPricingItemId}
                      data-testid="admin-create-reservation-confirm"
                    >
                      {t('calendar.register')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Button
                    className="w-full"
                    variant="primary"
                    leftIcon={<UserPlus size={18} />}
                    onClick={onOpenUserSearch}
                    data-testid="admin-open-user-search"
                  >
                    {t('calendar.registerUser')}
                  </Button>
                  {slot.status === 'locked' ? (
                    <>
                      <Button
                        className="w-full"
                        variant="secondary"
                        leftIcon={<Unlock size={18} />}
                        onClick={onUnlockSlot}
                        isLoading={isUpdating}
                      >
                        {t('calendar.unlockSlot')}
                      </Button>
                      <Button
                        className="w-full"
                        variant="danger"
                        onClick={onDeleteSlot}
                        isLoading={isDeleting}
                      >
                        {t('calendar.deleteSlot')}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        className="w-full"
                        variant="secondary"
                        leftIcon={<Lock size={18} />}
                        onClick={onLockSlot}
                        isLoading={isUpdating}
                      >
                        {t('calendar.lockSlot')}
                      </Button>
                      {slot.status === 'cancelled' && (
                        <Button
                          className="w-full"
                          variant="danger"
                          onClick={onDeleteSlot}
                          isLoading={isDeleting}
                        >
                          {t('calendar.deleteSlot')}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* Cancel confirmation overlay */}
          {showCancelConfirm && slot.reservationId && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
              <div className="bg-white dark:bg-dark-surface rounded-lg p-6 max-w-sm mx-4 shadow-xl">
                <h3 className="text-lg font-semibold text-neutral-900 dark:text-white mb-2">
                  {t('calendar.confirmCancel')}
                </h3>
                <p className="text-neutral-600 dark:text-neutral-300 mb-4">
                  {t('calendar.confirmCancelText')}{' '}
                  <strong>{slot.assignedUserName || slot.assignedUserEmail}</strong>?
                  {cancelWithRefund && ' ' + t('calendar.creditsWillBeRefunded')}
                  {!cancelWithRefund && ' ' + t('calendar.creditsWontBeRefunded')}
                </p>
                <div className="flex flex-col-reverse gap-3 sm:flex-row">
                  <Button variant="secondary" className="flex-1" onClick={onCloseCancelConfirm}>
                    {t('calendar.no')}
                  </Button>
                  <Button variant="danger" className="flex-1" onClick={onConfirmCancel} isLoading={isCancelling}>
                    {t('calendar.yesCancel')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
    <WorkoutLogModal
      isOpen={isWorkoutLogOpen && !!reservationId}
      onClose={() => setIsWorkoutLogOpen(false)}
      reservationId={reservationId}
      workoutLog={workoutLog}
      subtitle={slot ? `${slot.assignedUserName || slot.assignedUserEmail || t('calendar.unknown')} · ${new Date(slot.date).toLocaleDateString(i18n.language)} · ${formatSlotTime(slot.startTime)} - ${formatSlotTime(slot.endTime)}` : undefined}
    />
    </>
  )
}
