import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { ReactNode } from 'react'

// The hook pulls in authStore -> @/main (createRoot). Mock it.
vi.mock('@/main', () => ({
  queryClient: { invalidateQueries: () => {}, clear: () => {} },
}))

// Toast provider only exposes the hook — stub it out so we don't need a DOM tree.
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}))

// i18n — simple identity translator so tests are locale-free.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}))

import { useCalendarMutations } from './useCalendarMutations'
import { useCreditBalance } from './useCreditBalance'
import { creditApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { fakeClientUser } from '@/test/msw/handlers'
import type { CreditBalance } from '@/types/api'

const booking = { date: '2026-05-10', startTime: '10:00', endTime: '11:00', slotId: 'slot-1' }

function pendingBalance() {
  let finish!: (balance: number) => void
  const pending = new Promise<CreditBalance>(resolve => {
    finish = balance => resolve({ userId: fakeClientUser.id, balance })
  })
  return { pending, finish }
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('useCalendarMutations', () => {
  afterEach(() => vi.restoreAllMocks())

  beforeEach(() => {
    useAuthStore.setState({
      user: fakeClientUser,
      accessToken: 'tok',
      refreshToken: null,
      isAuthenticated: true,
      isLoading: false,
    })
    server.use(http.post('/api/reservations', () => HttpResponse.json({
      ...booking, id: 'r1', userId: fakeClientUser.id, status: 'confirmed', creditsUsed: 2,
    })))
  })

  it('createReservation success refreshes user credits', async () => {
    server.use(
      http.get('/api/credits/balance', () => HttpResponse.json({ userId: fakeClientUser.id, balance: 8 })),
    )

    const { result } = renderHook(() => useCalendarMutations(), { wrapper })

    await act(async () => {
      await result.current.createReservation.mutateAsync(booking)
    })

    await waitFor(() => {
      expect(useAuthStore.getState().user?.credits).toBe(8)
    })
  })

  it.each(['older first', 'newer first', 'unmount between reads'])('keeps the second booking balance (%s)', async order => {
    const initial = pendingBalance()
    const older = pendingBalance()
    const newer = pendingBalance()
    const reads = vi.spyOn(creditApi, 'getBalance')
      .mockReturnValueOnce(initial.pending)
      .mockReturnValueOnce(older.pending)
      .mockReturnValueOnce(newer.pending)
    const { result, unmount } = renderHook(() => {
      useCreditBalance()
      return { ...useCalendarMutations(), client: useQueryClient() }
    }, { wrapper })

    await act(async () => {
      await result.current.createReservation.mutateAsync(booking)
      await result.current.createReservation.mutateAsync({ ...booking, slotId: 'slot-2' })
    })
    expect(reads).toHaveBeenCalledTimes(3)
    await act(async () => initial.finish(12))
    if (order === 'newer first') {
      await act(async () => newer.finish(6))
      await act(async () => older.finish(8))
    } else {
      await act(async () => older.finish(8))
      expect(useAuthStore.getState().user?.credits).toBe(fakeClientUser.credits)
      if (order === 'unmount between reads') unmount()
      await act(async () => newer.finish(6))
    }
    expect(useAuthStore.getState().user?.credits).toBe(6)
    expect(result.current.client.getQueryData(['credits', 'balance', fakeClientUser.id])).toBe(6)
  })

  it('re-reads the refund without a mounted balance query when a booking refresh finishes during cancellation', async () => {
    const bookingBalance = pendingBalance()
    let confirmCancel!: () => void
    const pendingCancel = new Promise<void>(resolve => { confirmCancel = resolve })
    const reads = vi.spyOn(creditApi, 'getBalance')
      .mockReturnValueOnce(bookingBalance.pending)
      .mockResolvedValueOnce({ userId: fakeClientUser.id, balance: 9 })
    server.use(
      http.delete('/api/reservations/r1', async () => {
        await pendingCancel
        return HttpResponse.json({ refundAmount: 1 })
      }),
    )
    const { result } = renderHook(() => useCalendarMutations(), { wrapper })

    await act(async () => { await result.current.createReservation.mutateAsync(booking) })
    act(() => result.current.cancelReservation.mutate('r1'))
    await waitFor(() => expect(result.current.cancelReservation.isPending).toBe(true))
    await act(async () => bookingBalance.finish(8))
    expect(useAuthStore.getState().user?.credits).toBe(8)
    confirmCancel()
    await waitFor(() => expect(useAuthStore.getState().user?.credits).toBe(9))
    expect(reads).toHaveBeenCalledTimes(2)
  })

  it('cancelReservation success adds refund amount back to balance', async () => {
    const balance = pendingBalance()
    vi.spyOn(creditApi, 'getBalance').mockReturnValueOnce(balance.pending)
    server.use(
      http.delete('/api/reservations/r1', () =>
        HttpResponse.json({
          reservation: {},
          refundAmount: 1,
          refundPercentage: 100,
          policyApplied: 'FULL_REFUND',
        })
      ),
    )

    // Seed user with fewer credits so the refund bumps them up.
    useAuthStore.setState({ ...useAuthStore.getState(), user: { ...fakeClientUser, credits: 3 } })

    const { result } = renderHook(() => useCalendarMutations(), { wrapper })

    await act(async () => {
      await result.current.cancelReservation.mutateAsync('r1')
    })

    expect(useAuthStore.getState().user?.credits).toBe(4)
    await act(async () => balance.finish(5))
    expect(useAuthStore.getState().user?.credits).toBe(5)
  })
})
