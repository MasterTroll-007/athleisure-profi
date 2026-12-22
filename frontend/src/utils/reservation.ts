import type { Reservation, Slot } from '@/types/api'

// Free slots can retain the cancelled reservation's ID and client after being locked again.
export const hasActiveBooking = (slot: Slot) =>
  slot.currentBookings > 0 || (slot.status === 'reserved' && Boolean(slot.reservationId || slot.assignedUserId))

const pragueClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function pragueNow(): string {
  const parts = pragueClock.formatToParts(Date.now())
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`
}

// `date` and `startTime` are Prague wall-clock values without a timezone, so they are compared
// as strings with the Prague clock. `HH:mm` also works: it does not sort after `HH:mm:00`.
export function canCancelReservation({ status, date, startTime }: Reservation): boolean {
  return status === 'confirmed' && `${date}T${startTime}` > pragueNow()
}
