import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import Payments from './Payments'

it('keeps full monthly totals across pages and refreshes them after settlement', async () => {
  let settled = false
  const createdAt = new Date()
  const month = createdAt.toLocaleDateString('sv-SE', {
    year: 'numeric', month: '2-digit', timeZone: 'Europe/Prague',
  })
  server.use(
    http.get('/api/admin/payments/summary', () =>
      HttpResponse.json([settled
        ? { month, paidTotal: 2200, paidCount: 22, pendingCount: 0 }
        : { month, paidTotal: 2100, paidCount: 21, pendingCount: 1 }])
    ),
    http.get('/api/admin/payments', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'))
      const content = Array.from({ length: page ? 2 : 20 }, (_, i) => ({
        id: String(20 * page + i), userName: 'Client ' + (20 * page + i),
        amount: 100, createdAt, state: page && i && !settled ? 'CREATED' : 'PAID',
      }))
      return HttpResponse.json({ content, totalElements: 22, totalPages: 2, page, size: 20 })
    })
  )
  renderWithProviders(<ToastProvider><Payments /></ToastProvider>)
  const checkStats = () => {
    expect(screen.getAllByText(/2\s?100\s*Kč/)).toHaveLength(2)
    expect(screen.getByText('21')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
  }
  await screen.findByText('Client 0')
  await waitFor(checkStats)
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.next') }))
  await screen.findByText('Client 21')
  checkStats()

  settled = true
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.previous') }))
  await screen.findByText('Client 0')
  await waitFor(() => {
    expect(screen.getAllByText(/2\s?200\s*Kč/)).toHaveLength(2)
    expect(screen.getByText('22')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })
})

it('shows payment rows even when the summary fails', async () => {
  server.use(
    http.get('/api/admin/payments/summary', () => new HttpResponse(null, { status: 503 })),
    http.get('/api/admin/payments', () => HttpResponse.json({
      content: [{ id: '1', userName: 'Client 1', amount: 100, createdAt: new Date(), state: 'PAID' }],
      totalElements: 1, totalPages: 1, page: 0, size: 20,
    })),
  )
  const { queryClient } = renderWithProviders(<ToastProvider><Payments /></ToastProvider>)
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  expect(await screen.findByText('Client 1')).toBeInTheDocument()
  expect(screen.getAllByText('—')).toHaveLength(4)
})
