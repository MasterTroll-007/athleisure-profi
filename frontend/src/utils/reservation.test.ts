import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Reservation } from '@/types/api'
import { canCancelReservation } from './reservation'

function reservation(date: string, startTime: string, status: Reservation['status'] = 'confirmed') {
  return { date, startTime, status } as Reservation
}

describe('canCancelReservation', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // Explicit UTC instants keep the expectations independent of the machine timezone.
  it.each([
    ['winter (UTC+1)', '2026-01-15', '2026-01-15T09:30:00Z'],
    ['summer (UTC+2)', '2026-07-15', '2026-07-15T08:30:00Z'],
  ])('allows only a strictly future Prague start in %s', (_season, date, startInstant) => {
    const start = Date.parse(startInstant)

    vi.setSystemTime(start - 1000)
    expect(canCancelReservation(reservation(date, '10:30'))).toBe(true)
    expect(canCancelReservation(reservation(date, '10:30:00'))).toBe(true)

    vi.setSystemTime(start)
    expect(canCancelReservation(reservation(date, '10:30'))).toBe(false)
    expect(canCancelReservation(reservation(date, '10:30:00'))).toBe(false)

    vi.setSystemTime(start + 1000)
    expect(canCancelReservation(reservation(date, '10:30'))).toBe(false)
  })

  it('compares against the Prague date when the UTC date is still the previous day', () => {
    vi.setSystemTime(new Date('2026-01-14T23:30:00Z')) // 00:30 on 15 January in Prague

    expect(canCancelReservation(reservation('2026-01-15', '00:15'))).toBe(false)
    expect(canCancelReservation(reservation('2026-01-15', '00:45'))).toBe(true)
  })

  it.each(['cancelled', 'completed', 'no_show'] as const)('rejects a future %s reservation', status => {
    vi.setSystemTime(new Date('2026-01-15T08:00:00Z'))

    expect(canCancelReservation(reservation('2026-01-16', '10:30', status))).toBe(false)
  })
})
