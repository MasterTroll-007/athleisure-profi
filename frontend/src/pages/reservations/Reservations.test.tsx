import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { reservationApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { fakeClientUser } from '@/test/msw/handlers'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import type { CancellationRefundPreview } from '@/types/api'
import MyReservations from './MyReservations'
import NewReservation from './NewReservation'

vi.mock('@/main', () => ({ queryClient: { clear: vi.fn() } }))

const booking = {
  id: 'r1', date: '2026-05-12', startTime: '10:30', endTime: '11:30',
  status: 'confirmed', creditsUsed: 4, pricingItemName: 'Training session',
}
const preview: CancellationRefundPreview = {
  reservationId: booking.id, creditsUsed: 4, refundAmount: 2, refundPercentage: 50,
  policyApplied: 'PARTIAL_REFUND', hoursUntilReservation: 0.5,
}
const cancelButton = { name: 'Cancel reservation' }

function reservations(...content: (typeof booking)[]) {
  return http.get('/api/reservations', () => HttpResponse.json({
    content, page: 0, size: 10, totalPages: 1, totalElements: content.length,
  }))
}

beforeEach(async () => {
  vi.setSystemTime(new Date('2026-05-12T10:00:00+02:00'))
  vi.stubGlobal('scrollTo', vi.fn())
  await i18n.changeLanguage('en')
  useAuthStore.setState({ user: fakeClientUser })
  server.use(
    reservations(booking),
    http.get('/api/reservations/workouts/my', () => HttpResponse.json({ content: [] })),
    http.get('/api/feedback/my', () => HttpResponse.json({ content: [] })),
    http.get('/api/credits/pricing', () => HttpResponse.json([])),
    http.get('/api/reservations/r1/refund-preview', () => HttpResponse.json(preview)),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Client cancellation', () => {
  async function clickCalendarBooking() {
    const { queryClient } = renderWithProviders(<ToastProvider><NewReservation /></ToastProvider>)
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    fireEvent.click(await screen.findByText(booking.pricingItemName))
  }

  it.each([390, 1280])('shows the server preview for a calendar booking in 30 minutes at %ipx', async width => {
    vi.stubGlobal('innerWidth', width)
    await clickCalendarBooking()
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText(/2 .*50%/)).toBeInTheDocument()
    expect(dialog.queryByText(/\+4/)).not.toBeInTheDocument()
  })

  it('does not open cancellation at the calendar start time', async () => {
    vi.setSystemTime(new Date('2026-05-12T10:30:00+02:00'))
    await clickCalendarBooking()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByRole('alert')).not.toHaveTextContent('24 hours')
  })

  it('only offers cancellation before start for confirmed reservations and applies the final refund', async () => {
    server.use(
      reservations(
        booking,
        { ...booking, id: 'started', startTime: '10:00' },
        { ...booking, id: 'cancelled', startTime: '11:00', date: '2026-05-15', status: 'cancelled' },
      ),
      http.delete('/api/reservations/r1', () => HttpResponse.json({
        reservation: { ...booking, status: 'cancelled' },
        refundAmount: 1, refundPercentage: 25, policyApplied: 'PARTIAL_REFUND',
      })),
      http.get('/api/credits/balance', () => HttpResponse.json({
        userId: fakeClientUser.id, balance: fakeClientUser.credits + 1,
      })),
    )
    const user = userEvent.setup()
    renderWithProviders(<ToastProvider><MyReservations /></ToastProvider>)

    await screen.findByText('10:30 - 11:30')
    await user.click(screen.getByRole('button', cancelButton))
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText(/2 .*50%/)).toBeInTheDocument()
    expect(useAuthStore.getState().user?.credits).toBe(fakeClientUser.credits)
    await user.click(dialog.getByRole('button', cancelButton))
    await waitFor(() => expect(useAuthStore.getState().user?.credits).toBe(fakeClientUser.credits + 1))
    expect(await screen.findByRole('alert')).toHaveTextContent('1 credit refunded')
  })

  it('keeps cancellation available without promising a refund if the preview fails', async () => {
    server.use(
      reservations({ ...booking, date: '2026-05-15' }),
      http.get('/api/reservations/r1/refund-preview', () => new HttpResponse(null, { status: 500 })),
      http.delete('/api/reservations/r1', () => HttpResponse.json({ error: 'Already cancelled' }, { status: 400 })),
    )
    const user = userEvent.setup()
    renderWithProviders(<ToastProvider><MyReservations /></ToastProvider>)
    await user.click(await screen.findByRole('button', cancelButton))
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText(/refund preview is unavailable/i)).toBeInTheDocument()
    expect(dialog.queryByText(/was refunded|will be refunded/i)).not.toBeInTheDocument()
    expect(dialog.getByRole('button', cancelButton)).toBeEnabled()
    await user.click(dialog.getByRole('button', cancelButton))
    expect(await screen.findByRole('alert')).toHaveTextContent('Already cancelled')
    expect(useAuthStore.getState().user?.credits).toBe(fakeClientUser.credits)
  })

  it('allows cancellation when the refund preview stalls', async () => {
    const getPreview = vi.spyOn(reservationApi, 'getRefundPreview')
      .mockReturnValueOnce(new Promise<CancellationRefundPreview>(() => {}))
    server.use(http.delete('/api/reservations/r1', () => HttpResponse.json({
      reservation: { ...booking, status: 'cancelled' },
      refundAmount: 1, refundPercentage: 25, policyApplied: 'PARTIAL_REFUND',
    })))
    renderWithProviders(<ToastProvider><MyReservations /></ToastProvider>)
    fireEvent.click(await screen.findByRole('button', cancelButton))
    const dialog = within(screen.getByRole('dialog'))
    const confirm = dialog.getByRole('button', cancelButton)
    expect(confirm).toBeDisabled()
    expect(await dialog.findByText(/refund preview is unavailable/i, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(getPreview.mock.calls[0][1]?.aborted).toBe(true)
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    expect(await screen.findByRole('alert')).toHaveTextContent('1 credit refunded')
  })

  it('reports a zero refund from cancellation even after a full calendar preview', async () => {
    server.use(
      http.get('/api/reservations/r1/refund-preview', () => HttpResponse.json({
        ...preview, refundAmount: 4, refundPercentage: 100, policyApplied: 'NO_POLICY',
      })),
      http.delete('/api/reservations/r1', () => HttpResponse.json({
        reservation: { ...booking, status: 'cancelled' },
        refundAmount: 0, refundPercentage: 0, policyApplied: 'NO_REFUND',
      })),
    )
    await clickCalendarBooking()
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText(/4 .*100%/)).toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', cancelButton))
    expect(await screen.findByRole('alert')).toHaveTextContent('0 credits refunded')
    expect(useAuthStore.getState().user?.credits).toBe(fakeClientUser.credits)
  })

  it('ignores a preview that arrives after switching reservations', async () => {
    server.use(reservations(
      { ...booking, date: '2026-05-15' },
      { ...booking, id: 'r2', date: '2026-05-16' },
    ))
    let finishFirst!: (result: CancellationRefundPreview) => void
    const first = new Promise<CancellationRefundPreview>(resolve => { finishFirst = resolve })
    const getPreview = vi.spyOn(reservationApi, 'getRefundPreview')
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({ ...preview, reservationId: 'r2', refundAmount: 0, refundPercentage: 0, policyApplied: 'NO_REFUND' })
    const user = userEvent.setup()
    renderWithProviders(<ToastProvider><MyReservations /></ToastProvider>)
    const buttons = await screen.findAllByRole('button', cancelButton)
    await user.click(buttons[0])
    expect(getPreview).toHaveBeenCalledTimes(1)
    expect(within(screen.getByRole('dialog')).getByRole('button', cancelButton)).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(getPreview.mock.calls[0][1]?.aborted).toBe(true)
    await user.click(buttons[1])
    expect(await screen.findByText(/No credits/i)).toBeInTheDocument()
    await act(async () => { finishFirst(preview) })
    expect(screen.getByText(/No credits/i)).toBeInTheDocument()
    expect(screen.queryByText(/50%/)).not.toBeInTheDocument()
  })
})

it('reaches reservation 11 on both tabs without workouts and starts each tab on page one', async () => {
  const requests: string[] = []
  server.use(http.get('/api/reservations', ({ request }) => {
    const params = new URL(request.url).searchParams
    const scope = params.get('scope')
    const page = Number(params.get('page'))
    const size = Number(params.get('size'))
    requests.push(`${scope}-${page}`)
    const rows = Array.from({ length: 11 }, (_, i) => ({
      ...booking, id: String(i), date: scope === 'past' ? '2026-05-01' : '2026-05-15',
      startTime: `${10 + i}:00`, endTime: `${11 + i}:00`,
    }))
    return HttpResponse.json({
      content: rows.slice(page * size, (page + 1) * size), page, size, totalPages: 2, totalElements: 11,
    })
  }))
  const user = userEvent.setup()
  renderWithProviders(<ToastProvider><MyReservations /></ToastProvider>)
  for (const tab of ['Past', 'Upcoming']) {
    await screen.findByText('10:00 - 11:00')
    expect(screen.queryByText('20:00 - 21:00')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('20:00 - 21:00')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: tab }))
  }
  expect(await screen.findByText('10:00 - 11:00')).toBeInTheDocument()
  expect(requests).toEqual(['upcoming-0', 'upcoming-1', 'past-0', 'past-1', 'upcoming-0'])
})
