import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { MapPin } from 'lucide-react'
import { Modal, Button, Spinner } from '@/components/ui'
import { reservationApi } from '@/services/api'
import { formatTime } from '@/utils/formatters'
import type { Reservation } from '@/types/api'

interface CancelReservationModalProps {
  isOpen: boolean
  reservation: Reservation | null
  isLoading: boolean
  onConfirm: () => void
  onClose: () => void
}

export function CancelReservationModal({
  isOpen,
  reservation,
  isLoading,
  onConfirm,
  onClose,
}: CancelReservationModalProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const reservationId = isOpen ? reservation?.id : undefined
  const { data, isFetching, isError } = useQuery({
    queryKey: ['refundPreview', reservationId],
    queryFn: ({ signal }) => reservationApi.getRefundPreview(reservationId!, signal),
    enabled: !!reservationId,
    gcTime: 0,
    retry: false,
  })

  useEffect(() => {
    if (!reservationId || !isFetching) return
    const timeout = window.setTimeout(() => {
      // A timeout must not restore an older refund estimate.
      void queryClient.cancelQueries({ queryKey: ['refundPreview', reservationId], exact: true }, { revert: false })
    }, 2_000)
    return () => window.clearTimeout(timeout)
  }, [isFetching, queryClient, reservationId])

  const preview = !isFetching && !isError && data?.reservationId === reservation?.id ? data : undefined

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('myReservations.cancelReservation')} size="sm">
      {reservation && (
        <div className="space-y-4">
          <p className="text-neutral-700 dark:text-neutral-300">{t('myReservations.cancelConfirm')}</p>
          <div className="p-4 bg-neutral-50 dark:bg-dark-surface rounded-lg">
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">{t('reservation.date')}</p>
            <p className="font-medium text-neutral-900 dark:text-white">
              {new Date(`${reservation.date}T${reservation.startTime}`).toLocaleDateString(i18n.language, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </p>
          </div>
          <div className="p-4 bg-neutral-50 dark:bg-dark-surface rounded-lg">
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">{t('reservation.time')}</p>
            <p className="font-mono font-semibold text-lg text-neutral-900 dark:text-white">
              {formatTime(reservation.startTime)} - {formatTime(reservation.endTime)}
            </p>
            {preview && preview.hoursUntilReservation >= 1 && (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {new Intl.RelativeTimeFormat(i18n.language).format(Math.floor(preview.hoursUntilReservation), 'hour')}
              </p>
            )}
          </div>
          {reservation.locationName && (
            <div className="p-4 bg-neutral-50 dark:bg-dark-surface rounded-lg">
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-1">
                {t('admin.locations.label')}
              </p>
              <div className="flex items-start gap-3">
                <span
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full flex-shrink-0 mt-0.5"
                  style={{ backgroundColor: reservation.locationColor || '#9CA3AF' }}
                >
                  <MapPin size={16} className="text-white" />
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-neutral-900 dark:text-white">{reservation.locationName}</p>
                  {reservation.locationAddress && (
                    <p className="text-sm text-neutral-600 dark:text-neutral-300 whitespace-pre-line">
                      {reservation.locationAddress}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
          <div aria-live="polite">
            {isFetching ? (
              <Spinner className="mx-auto" />
            ) : !preview ? (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {t('myReservations.refundUnavailable')}
              </p>
            ) : preview.refundAmount > 0 ? (
              <div className={`p-3 rounded-lg ${preview.refundPercentage === 100
                ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300'}`}>
                <p className="text-sm">{t('myReservations.refund')}</p>
                <p className="font-semibold">+{preview.refundAmount} ({preview.refundPercentage}%)</p>
              </div>
            ) : (
              <p className="p-3 rounded-lg text-sm bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300">
                {t('myReservations.noRefund')}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              {t('common.back')}
            </Button>
            <Button variant="danger" className="flex-1" onClick={onConfirm} isLoading={isLoading} disabled={isFetching}>
              {t('myReservations.cancelReservation')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
