import { useState, useCallback, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Calendar, Clock, Download, Star, X } from 'lucide-react'
import { CancelReservationModal } from '@/components/calendar/modals/CancelReservationModal'
import { Card, Button, Badge, Modal, Pagination, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ReservationSkeleton } from '@/components/ui/Skeleton'
import EmptyState from '@/components/ui/EmptyState'
import PullToRefresh from '@/components/ui/PullToRefresh'
import { feedbackApi, reservationApi } from '@/services/api'
import { useCancelReservation } from '@/hooks/useCalendarMutations'
import { formatDate, formatTime } from '@/utils/formatters'
import { canCancelReservation } from '@/utils/reservation'
import type { Reservation } from '@/types/api'

export default function MyReservations() {
  const { t, i18n } = useTranslation()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>('upcoming')
  const [page, setPage] = useState(0)
  const [canceling, setCanceling] = useState<Reservation | null>(null)
  const [feedbackReservation, setFeedbackReservation] = useState<Reservation | null>(null)
  const [feedbackRating, setFeedbackRating] = useState(5)
  const [feedbackComment, setFeedbackComment] = useState('')

  const { data: reservationsPage, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['reservations', activeTab, page],
    queryFn: () => reservationApi.getMyReservations(activeTab, page, 10),
  })

  const { data: workoutsPage } = useQuery({
    queryKey: ['myWorkouts'],
    queryFn: () => reservationApi.getMyWorkouts(0, 10),
  })

  const { data: myFeedbackPage } = useQuery({
    queryKey: ['myFeedback'],
    queryFn: () => feedbackApi.getMyFeedback(0, 500),
  })

  const feedbackByReservation = useMemo(() => {
    return new Set((myFeedbackPage?.content || []).map((feedback) => feedback.reservationId))
  }, [myFeedbackPage])

  const changeTab = (tab: typeof activeTab) => {
    if (tab === activeTab) return
    setActiveTab(tab)
    setPage(0)
  }

  const handleRefresh = useCallback(async () => {
    await refetch()
  }, [refetch])

  const displayedReservations = reservationsPage?.content || []
  const cancelMutation = useCancelReservation({
    onUserCancelSuccess: () => {
      setCanceling(null)
      if (page > 0 && displayedReservations.length === 1) setPage(page - 1)
    },
    onUserCancelError: () => setCanceling(null),
  })

  const feedbackMutation = useMutation({
    mutationFn: () => feedbackApi.create(feedbackReservation!.id, feedbackRating, feedbackComment || undefined),
    onSuccess: () => {
      showToast('success', t('feedback.saved', 'Hodnocení uloženo'))
      queryClient.invalidateQueries({ queryKey: ['myFeedback'] })
      setFeedbackReservation(null)
      setFeedbackRating(5)
      setFeedbackComment('')
    },
    onError: (error: { response?: { data?: { error?: string; message?: string } } }) => {
      showToast('error', error.response?.data?.error || error.response?.data?.message || t('errors.somethingWrong'))
    },
  })

  const handleCancelClick = (reservation: Reservation) => {
    if (canCancelReservation(reservation)) {
      setCanceling(reservation)
    } else {
      showToast('error', t('myReservations.cancelTooLate'))
    }
  }

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleCalendarExport = async () => {
    try {
      const blob = await reservationApi.downloadIcal()
      downloadBlob(blob, 'reservations.ics')
    } catch {
      showToast('error', t('errors.somethingWrong'))
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'confirmed':
        return <Badge variant="success">{t(`reservationStatus.${status}`)}</Badge>
      case 'cancelled':
        return <Badge variant="danger">{t(`reservationStatus.${status}`)}</Badge>
      case 'completed':
        return <Badge variant="info">{t(`reservationStatus.${status}`)}</Badge>
      default:
        return <Badge>{t(`reservationStatus.${status}`)}</Badge>
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-heading font-bold text-neutral-900 dark:text-white">
          {t('myReservations.title')}
        </h1>
        <Button variant="secondary" size="sm" leftIcon={<Download size={16} />} onClick={handleCalendarExport}>
          {t('admin.exportCalendar')}
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 p-1 bg-neutral-100 dark:bg-dark-surface rounded-lg" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === 'upcoming'}
          onClick={() => changeTab('upcoming')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors ${
            activeTab === 'upcoming'
              ? 'bg-white dark:bg-dark-surfaceHover text-neutral-900 dark:text-white shadow-sm'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {t('myReservations.upcoming')}
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'past'}
          onClick={() => changeTab('past')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors ${
            activeTab === 'past'
              ? 'bg-white dark:bg-dark-surfaceHover text-neutral-900 dark:text-white shadow-sm'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {t('myReservations.past')}
        </button>
      </div>

      {/* Reservations list */}
      <PullToRefresh onRefresh={handleRefresh} className="min-h-[200px]">
        {isLoading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <ReservationSkeleton key={i} />
            ))}
          </div>
        ) : displayedReservations.length > 0 ? (
          <div className="space-y-3">
            {displayedReservations.map((reservation) => (
              <Card key={reservation.id} variant="bordered">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-14 h-14 bg-primary-100 dark:bg-primary-900/30 rounded-lg flex flex-col items-center justify-center">
                      <span className="text-xs text-primary-600 dark:text-primary-400 font-medium">
                        {new Date(reservation.date).toLocaleDateString(i18n.language, {
                          weekday: 'short',
                        })}
                      </span>
                      <span className="text-lg font-bold text-primary-700 dark:text-primary-300">
                        {new Date(reservation.date).getDate()}
                      </span>
                    </div>

                    <div>
                      <p className="font-medium text-neutral-900 dark:text-white">
                        {formatDate(reservation.date)}
                      </p>
                      <div className="flex items-center gap-1 text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                        <Clock size={14} />
                        <span>
                          {formatTime(reservation.startTime)} - {formatTime(reservation.endTime)}
                        </span>
                      </div>
                      <div className="mt-2">{getStatusBadge(reservation.status)}</div>
                    </div>
                  </div>

                  {activeTab === 'upcoming' && canCancelReservation(reservation) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('myReservations.cancelReservation')}
                      onClick={() => handleCancelClick(reservation)}
                      className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 min-h-[44px] min-w-[44px]"
                    >
                      <X size={18} />
                    </Button>
                  ) : activeTab === 'past' && !feedbackByReservation.has(reservation.id) ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Star size={16} />}
                      onClick={() => setFeedbackReservation(reservation)}
                    >
                      {t('feedback.rate', 'Ohodnotit')}
                    </Button>
                  ) : activeTab === 'past' && feedbackByReservation.has(reservation.id) ? (
                    <Badge variant="info">{t('feedback.rated', 'Ohodnoceno')}</Badge>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Calendar}
            title={t('myReservations.noReservations')}
            description={activeTab === 'upcoming' ? t('myReservations.noUpcoming') : undefined}
          />
        )}
      </PullToRefresh>

      {reservationsPage && (
        <Pagination
          page={reservationsPage.page}
          totalPages={reservationsPage.totalPages}
          totalElements={reservationsPage.totalElements}
          size={reservationsPage.size}
          onPageChange={setPage}
          isLoading={isFetching}
        />
      )}

      {activeTab === 'past' && workoutsPage && workoutsPage.content.length > 0 && (
        <Card variant="bordered">
          <h2 className="text-lg font-heading font-semibold text-neutral-900 dark:text-white mb-4">
            {t('workouts.title')}
          </h2>
          <div className="space-y-3">
            {workoutsPage.content.map((workout) => (
              <div key={workout.id} className="rounded-lg bg-neutral-50 dark:bg-dark-surface p-3">
                <p className="font-medium text-neutral-900 dark:text-white">
                  {workout.date ? formatDate(workout.date) : t('workouts.title')}
                </p>
                {workout.exercises.length > 0 && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-1">
                    {workout.exercises.map((exercise) => exercise.name).filter(Boolean).join(', ')}
                  </p>
                )}
                {workout.notes && (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 whitespace-pre-wrap">
                    {workout.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <CancelReservationModal
        isOpen={!!canceling}
        reservation={canceling}
        isLoading={cancelMutation.isPending}
        onConfirm={() => canceling && cancelMutation.mutate(canceling.id)}
        onClose={() => setCanceling(null)}
      />

      <Modal
        isOpen={!!feedbackReservation}
        onClose={() => setFeedbackReservation(null)}
        title={t('feedback.rate', 'Ohodnotit trénink')}
        size="sm"
      >
        <div className="space-y-4">
          <div className="flex justify-center gap-1">
            {[1, 2, 3, 4, 5].map((rating) => (
              <button
                key={rating}
                type="button"
                onClick={() => setFeedbackRating(rating)}
                className={rating <= feedbackRating ? 'text-amber-500' : 'text-neutral-300 dark:text-neutral-600'}
              >
                <Star size={28} fill="currentColor" />
              </button>
            ))}
          </div>
          <Textarea
            value={feedbackComment}
            onChange={(e) => setFeedbackComment(e.target.value)}
            rows={4}
            className="resize-none"
            placeholder={t('feedback.commentPlaceholder', 'Poznámka k tréninku')}
          />
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <Button variant="secondary" className="flex-1" onClick={() => setFeedbackReservation(null)}>
              {t('common.cancel')}
            </Button>
            <Button className="flex-1" onClick={() => feedbackMutation.mutate()} isLoading={feedbackMutation.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
