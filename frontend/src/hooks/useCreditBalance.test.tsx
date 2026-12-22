import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/authStore'
import { fakeClientUser } from '@/test/msw/handlers'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import Home from '@/pages/Home'
import Profile from '@/pages/profile/Profile'
import BuyCredits from '@/pages/credits/BuyCredits'

vi.mock('@/main', () => ({ queryClient: { clear: vi.fn() } }))

beforeEach(() => {
  useAuthStore.setState({ user: { ...fakeClientUser, credits: 0 }, isAuthenticated: true, isLoading: false })
  server.use(http.get('/api/credits/packages', () => HttpResponse.json([])))
})

it('refreshes the balance and translated adjustments on navigation and focus', async () => {
  let balance = 15
  let adjustment = 5
  let reads = 0
  useAuthStore.setState({ user: { ...fakeClientUser, credits: balance } })
  server.use(
    http.get('/api/reservations/upcoming', () => HttpResponse.json({ content: [] })),
    http.get('/api/credits/balance', () => {
      reads++
      return HttpResponse.json({ userId: fakeClientUser.id, balance })
    }),
    http.get('/api/credits/history', () => HttpResponse.json({
      content: [{ id: 'adjustment', type: 'admin_adjustment', amount: adjustment, createdAt: '2026-01-01' }],
      page: 0, totalPages: 1, totalElements: 1, size: 10,
    })),
  )
  const { queryClient } = renderWithProviders(
    <ToastProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/credits" element={<BuyCredits />} />
      </Routes>
    </ToastProvider>
  )
  expect(await screen.findByText('Úprava adminem')).toBeVisible()
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  expect(screen.getByText('15')).toBeVisible()

  balance = 16
  adjustment = 1
  fireEvent.click(screen.getByRole('button', { name: i18n.t('home.buyCredits') }))
  expect(await screen.findByText('+1')).toBeVisible()
  expect(screen.getByText('Úprava adminem')).toBeVisible()
  expect(await screen.findByText('16')).toBeVisible()

  balance = 13
  adjustment = -3
  fireEvent.focus(window)
  expect(await screen.findByText('13')).toBeVisible()
  expect(await screen.findByText('-3')).toBeVisible()

  balance = 0
  adjustment = -13
  fireEvent(window, new Event('visibilitychange'))
  await waitFor(() => expect(useAuthStore.getState().user?.credits).toBe(0))
  expect(reads).toBe(4)
})

it.each([
  ['a newer balance', { ...fakeClientUser, credits: 9 }],
  ['a different account', { ...fakeClientUser, id: 'other', credits: 7 }],
  ['a signed-out session', null],
] as const)('does not overwrite %s with a late response', async (_, nextUser) => {
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  server.use(
    http.get('/api/credits/history', () => HttpResponse.json({ content: [] })),
    http.get('/api/credits/balance', async () => {
      await pending
      return HttpResponse.json({ userId: fakeClientUser.id, balance: 3 })
    })
  )
  const { queryClient } = renderWithProviders(<ToastProvider><BuyCredits /></ToastProvider>)
  await waitFor(() => expect(queryClient.isFetching()).toBe(1))
  act(() => useAuthStore.setState({ user: nextUser, isAuthenticated: !!nextUser }))
  finish()
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  expect(useAuthStore.getState().user).toBe(nextUser)
})

it('keeps credits refreshed while a profile save is in flight', async () => {
  let balance = 15
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  server.use(
    http.get('/api/credits/balance', () => HttpResponse.json({ userId: fakeClientUser.id, balance })),
    http.patch('/api/auth/me', async () => {
      await pending
      return HttpResponse.json({ ...fakeClientUser, credits: 15, emailRemindersEnabled: !fakeClientUser.emailRemindersEnabled })
    })
  )
  renderWithProviders(<ToastProvider><Profile /></ToastProvider>)
  await waitFor(() => expect(useAuthStore.getState().user?.credits).toBe(15))
  const reminders = screen.getByRole('checkbox', { name: i18n.t('profile.emailReminders') })
  fireEvent.click(reminders)
  await waitFor(() => expect(reminders).toBeDisabled())
  balance = 16
  fireEvent.focus(window)
  await waitFor(() => expect(useAuthStore.getState().user?.credits).toBe(16))
  finish()
  await screen.findByText(i18n.t('profile.saved'))
  expect(useAuthStore.getState().user?.credits).toBe(16)
  expect(useAuthStore.getState().user?.emailRemindersEnabled).toBe(!fakeClientUser.emailRemindersEnabled)
})
