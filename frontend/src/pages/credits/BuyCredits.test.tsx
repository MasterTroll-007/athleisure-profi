import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/authStore'
import { fakeClientUser } from '@/test/msw/handlers'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import BuyCredits from './BuyCredits'

vi.mock('@/main', () => ({ queryClient: { clear: vi.fn() } }))

beforeEach(() => {
  useAuthStore.setState({ user: { ...fakeClientUser, credits: 0 } })
  server.use(http.get('/api/credits/packages', () => HttpResponse.json([])))
})

it('refreshes the balance and history only after Stripe settlement', async () => {
  let checks = 0
  let historyReads = 0
  server.use(
    http.get('/api/stripe/status/cs_example', () =>
      HttpResponse.json({ status: ++checks === 1 ? 'processing' : 'completed' })
    ),
    http.get('/api/credits/history', () => {
      historyReads++
      return HttpResponse.json({ content: [] })
    }),
    http.get('/api/credits/balance', () => HttpResponse.json({ userId: fakeClientUser.id, balance: 10 }))
  )
  renderWithProviders(<ToastProvider><BuyCredits /></ToastProvider>, {
    route: '/credits?payment=success&session_id=cs_example',
  })
  await waitFor(() => expect(checks).toBe(1))
  expect(useAuthStore.getState().user?.credits).toBe(0)
  expect(await screen.findByText('10', {}, { timeout: 4500 })).toBeVisible()
  await waitFor(() => expect(screen.getByText(i18n.t('credits.creditsAdded'))).toBeVisible())
  await waitFor(() => expect(historyReads).toBe(2))
  expect(checks).toBe(2)
})

it('retries the payment status after a transient failure', async () => {
  let checks = 0
  server.use(
    http.get('/api/stripe/status/cs_retry', () =>
      ++checks === 1
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json({ status: 'completed' })
    ),
    http.get('/api/credits/history', () => HttpResponse.json({ content: [] })),
    http.get('/api/credits/balance', () => HttpResponse.json({ userId: fakeClientUser.id, balance: 10 }))
  )
  renderWithProviders(<ToastProvider><BuyCredits /></ToastProvider>, {
    route: '/credits?payment=success&session_id=cs_retry',
  })
  expect(await screen.findByText('10', {}, { timeout: 4500 })).toBeVisible()
  expect(checks).toBe(2)
})

it('keeps a confirmed payment confirmed when the balance cannot be loaded', async () => {
  let checks = 0
  let historyReads = 0
  let balanceReads = 0
  server.use(
    http.get('/api/stripe/status/cs_no_profile', () =>
      HttpResponse.json({ status: ++checks === 1 ? 'processing' : 'completed' })
    ),
    http.get('/api/credits/history', () => {
      historyReads++
      return HttpResponse.json({ content: [] })
    }),
    http.get('/api/credits/balance', () => {
      balanceReads++
      return new HttpResponse(null, { status: 503 })
    })
  )
  renderWithProviders(<ToastProvider><BuyCredits /></ToastProvider>, {
    route: '/credits?payment=success&session_id=cs_no_profile',
  })
  expect(
    await screen.findByText(i18n.t('credits.balanceUnavailable'), {}, { timeout: 4500 })
  ).toBeInTheDocument()
  await waitFor(() => expect(historyReads).toBe(2))
  expect(screen.queryByText(i18n.t('credits.paymentUnconfirmed'))).not.toBeInTheDocument()
  expect(useAuthStore.getState().user?.credits).toBe(0)
  expect(balanceReads).toBe(1)
})

it('does not trust a successful return URL for an expired checkout', async () => {
  let checked = false
  server.use(
    http.get('/api/stripe/status/cs_expired', () => {
      checked = true
      return HttpResponse.json({ status: 'expired' })
    }),
    http.get('/api/credits/history', () => HttpResponse.json({ content: [] }))
  )
  renderWithProviders(<ToastProvider><BuyCredits /></ToastProvider>, {
    route: '/credits?payment=success&session_id=cs_expired',
  })
  await waitFor(() => expect(checked).toBe(true))
  expect(useAuthStore.getState().user?.credits).toBe(0)
})
