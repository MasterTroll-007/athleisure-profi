import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui/Toast'
import i18n from '@/i18n'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/renderWithProviders'
import Pricing from './Pricing'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  ['cs', 'Balíček musí obsahovat alespoň 1 kredit.'],
  ['en', 'A package must contain at least 1 credit.'],
  ['sk', 'Balíček musí obsahovať aspoň 1 kredit.'],
])('localizes package validation in %s', async (language, message) => {
  vi.stubGlobal('scrollTo', vi.fn())
  await i18n.changeLanguage(language)
  server.use(http.get('/api/admin/packages', () => HttpResponse.json([])))
  renderWithProviders(<ToastProvider><Pricing /></ToastProvider>)
  fireEvent.click(screen.getByRole('button', { name: i18n.t('admin.newPackage') }))
  fireEvent.change(screen.getByLabelText(i18n.t('admin.creditsLabel')), { target: { value: '0' } })
  fireEvent.change(screen.getByLabelText(i18n.t('admin.priceCzk')), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }))
  await waitFor(() => expect(screen.getByText(message)).toBeVisible())
  expect(screen.getByText(i18n.t('errors.required'))).toBeVisible()
  expect(screen.getByText(i18n.t('admin.minimumPackagePrice'))).toBeVisible()
})
