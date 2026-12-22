import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { ADMIN_HOUR_HEIGHT } from '@/components/calendar/desktop/constants'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { adminApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { fakeAdminUser } from '@/test/msw/handlers'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import type { Slot } from '@/types/api'
import NewReservation from './NewReservation'

vi.mock('@/main', () => ({ queryClient: { clear: vi.fn() } }))

const first = { reservationId: 'r1', userId: 'u1', userName: 'Client A', userEmail: 'a@example.test', creditsUsed: 1 }
const second = { reservationId: 'r2', userId: 'u2', userName: 'Client B', userEmail: 'b@example.test', creditsUsed: 1 }
const slot: Slot = {
  id: 's1', date: '2026-05-12', startTime: '10:30', endTime: '11:45', durationMinutes: 75,
  status: 'reserved', currentBookings: 1, capacity: 1, reservationId: first.reservationId,
  assignedUserId: first.userId, assignedUserName: first.userName, assignedUserEmail: first.userEmail,
  pricingItems: [], note: null, createdAt: '2026-05-01T10:00:00Z', cancelledAt: null,
}
const move = { name: 'Reschedule reservation' }

beforeEach(async () => {
  vi.setSystemTime(new Date('2026-05-12T08:00:00'))
  vi.stubGlobal('scrollTo', vi.fn())
  await i18n.changeLanguage('en')
  useAuthStore.setState({ user: fakeAdminUser })
  server.use(
    http.get('/api/admin/reservations/r1/workout', () => HttpResponse.json(null)),
    http.patch('/api/admin/reservations/:id/reschedule', ({ params }) => HttpResponse.json({ id: params.id })),
    http.patch('/api/admin/slots/s1', () => HttpResponse.json(slot)),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function calendar(overrides: Partial<Slot>, bookings = [first]) {
  server.use(
    http.get('/api/admin/slots', () => HttpResponse.json([{ ...slot, ...overrides }])),
    http.get('/api/admin/slots/s1/cancellation-preview', () => HttpResponse.json({
      slotId: slot.id, affectedReservations: bookings, totalCreditsToRefund: bookings.length,
    })),
  )
  const update = vi.spyOn(adminApi, 'updateSlot')
  const reschedule = vi.spyOn(adminApi, 'rescheduleReservation')
  const { queryClient } = renderWithProviders(<ToastProvider><NewReservation /></ToastProvider>)
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  const event = await screen.findByTestId('reservation-slot')
  return { event, update, reschedule }
}

// Supply the layout missing from jsdom for a Tuesday to Thursday noon drop.
function dragToThursday(event: HTMLElement) {
  const grid = screen.getByTestId('desktop-time-grid-columns')
  vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 700, 16 * ADMIN_HOUR_HEIGHT))
  vi.spyOn(event, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 4.5 * ADMIN_HOUR_HEIGHT, 100, 100))
  fireEvent.pointerDown(event, { clientX: 100, clientY: 4.5 * ADMIN_HOUR_HEIGHT })
  const target = { clientX: 300, clientY: 6 * ADMIN_HOUR_HEIGHT }
  fireEvent.pointerMove(event, target)
  fireEvent.pointerUp(event, target)
}

it.each(['cancelled', 'locked'] as const)('moves a free %s slot despite its historical reservation ID', async status => {
  const { event, update, reschedule } = await calendar({ status, currentBookings: 0, cancelledAt: '2026-05-11T08:00:00Z' })
  dragToThursday(event)
  await screen.findByText('Slot updated')
  expect(update).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith('s1', {
    date: '2026-05-14', startTime: '12:00', endTime: '13:15',
  })
  expect(reschedule).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it.each([390, 1280])('reschedules a confirmed reservation from details at %ipx and keeps its duration', async width => {
  vi.stubGlobal('innerWidth', width)
  const { event, update, reschedule } = await calendar({})
  const user = userEvent.setup()
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  await user.click(await dialog.findByRole('button', move))
  expect(dialog.getByRole('radio', { name: /Client A/ })).toBeChecked()
  expect(dialog.getByRole('button', { name: /1 h 15 min/ })).toBeEnabled()
  await user.click(dialog.getByRole('button', { name: /^Date:/ }))
  await user.click(within(await screen.findByTestId('picker-panel')).getByRole('button', { name: '15' }))
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await screen.findByText('Reservation rescheduled')
  expect(reschedule).toHaveBeenCalledTimes(1)
  expect(reschedule).toHaveBeenCalledWith('r1', {
    date: '2026-05-15', startTime: '10:30', endTime: '11:45', createSlotIfMissing: true,
  })
  expect(update).not.toHaveBeenCalled()
})

it('keeps partial groups bookable but requires choosing a confirmed participant after dragging', async () => {
  const { event, update, reschedule } = await calendar({ status: 'unlocked', currentBookings: 2, capacity: 3 }, [first, second])
  const user = userEvent.setup()
  dragToThursday(event)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByTestId('admin-open-user-search')).toBeEnabled()
  await user.click(dialog.getByRole('button', { name: 'Edit' }))
  expect(dialog.getByRole('button', { name: /^Time:/ })).toBeDisabled()
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  await user.click(await dialog.findByRole('button', move))
  const save = dialog.getByRole('button', { name: 'Save' })
  expect(save).toBeDisabled()
  expect(dialog.getByRole('radio', { name: /Client A/ })).not.toBeChecked()
  await user.click(dialog.getByRole('radio', { name: /Client B/ }))
  await user.click(save)
  await screen.findByText('Reservation rescheduled')
  expect(reschedule).toHaveBeenCalledTimes(1)
  expect(reschedule).toHaveBeenCalledWith('r2', {
    date: '2026-05-14', startTime: '12:00', endTime: '13:15', createSlotIfMissing: true,
  })
  expect(update).not.toHaveBeenCalled()
})

it('shows saved notes in the same slot dialog and supports editing and clearing them', async () => {
  const { event } = await calendar({})
  const notes: (string | null)[] = []
  server.use(http.patch('/api/admin/reservations/r1/note', async ({ request }) => {
    const { note } = await request.json() as { note: string | null }
    notes.push(note)
    return HttpResponse.json({ id: 'r1', note })
  }))
  const user = userEvent.setup()
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  const addNote = 'Click to add note...'
  await user.click(dialog.getByText(addNote))
  await user.type(dialog.getByRole('textbox'), 'Warm up')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await screen.findByText('Note saved')
  expect(dialog.queryByRole('textbox')).not.toBeInTheDocument()

  await user.click(dialog.getByText('Warm up'))
  expect(dialog.getByRole('textbox')).toHaveValue('Warm up')
  await user.type(dialog.getByRole('textbox'), ' first')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await user.click(await dialog.findByText('Warm up first'))
  await user.clear(dialog.getByRole('textbox'))
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await user.click(await dialog.findByText(addNote))
  expect(dialog.getByRole('textbox')).toHaveValue('')
  expect(notes).toEqual(['Warm up', 'Warm up first', null])
})

it('keeps a failed note draft editable and restores the saved note on cancel', async () => {
  const { event } = await calendar({ note: 'Original' })
  server.use(http.patch('/api/admin/reservations/r1/note', () => new HttpResponse(null, { status: 500 })))
  const user = userEvent.setup()
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  await user.click(dialog.getByText('Original'))
  await user.type(dialog.getByRole('textbox'), ' draft')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await screen.findByText('Failed to save note')
  expect(screen.queryByText('Note saved')).not.toBeInTheDocument()
  expect(dialog.getByRole('textbox')).toHaveValue('Original draft')
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(dialog.getByText('Original')).toBeInTheDocument()
})

it('offers no move for a completed booking absent from the confirmed list', async () => {
  const { event } = await calendar({}, [])
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByText(/no confirmed reservations/i)).toBeInTheDocument()
  expect(dialog.queryByRole('button', move)).not.toBeInTheDocument()
})

it('does not fall back to the slot summary when confirmed bookings fail to load', async () => {
  const { event } = await calendar({ capacity: 2, currentBookings: 2 })
  server.use(http.get('/api/admin/slots/s1/cancellation-preview', () => new HttpResponse(null, { status: 500 })))
  fireEvent.click(event)
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByText(/could not load confirmed reservations/i)).toBeInTheDocument()
  expect(dialog.queryByRole('button', move)).not.toBeInTheDocument()
})
