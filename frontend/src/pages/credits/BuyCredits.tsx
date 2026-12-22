import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { isAxiosError } from 'axios'
import { CreditCard,Check, Download, TrendingUp, Star } from 'lucide-react'
import { Card, Button, Badge, Spinner, Pagination } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { creditApi, authApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { formatCredits, formatCurrency } from '@/utils/formatters'

export default function BuyCredits() {
  const { t, i18n } = useTranslation()
  const { user, updateUser } = useAuthStore()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [purchasingId, setPurchasingId] = useState<string | null>(null)
  const [transactionPage, setTransactionPage] = useState(0)
  const [params, setParams] = useSearchParams()
  const sessionId = params.get('payment') === 'success' ? params.get('session_id') : null
  const userId = user?.id

  // Checkout can redirect before the webhook has credited the account.
  useEffect(() => {
    if (!sessionId || !userId) return
    let stopped = false
    let timer: number | undefined
    const check = async (attempt: number) => {
      const retry = () => {
        if (attempt < 15) timer = window.setTimeout(() => check(attempt + 1), 2000)
        else showToast('info', t('credits.paymentUnconfirmed'))
      }
      let status: string
      try {
        status = await creditApi.getPaymentStatus(sessionId)
      } catch (error) {
        if (stopped) return
        // Network errors, 5xx, timeouts and rate limits may pass. Other errors will not.
        const code = isAxiosError(error) ? error.response?.status : undefined
        if (!code || code >= 500 || code === 408 || code === 429) retry()
        else showToast('info', t('credits.paymentUnconfirmed'))
        return
      }
      if (stopped) return
      if (status === 'pending' || status === 'processing') {
        retry()
        return
      }
      if (status !== 'completed') {
        showToast('error', t('credits.purchaseFailed'))
        return
      }
      queryClient.invalidateQueries({ queryKey: ['credits'] })
      try {
        const current = await authApi.getMe()
        if (stopped || current.id !== userId) return
        updateUser(current)
        showToast('success', t('credits.creditsAdded'))
      } catch {
        if (stopped) return
        showToast('info', t('credits.balanceUnavailable'))
      }
      const remaining = new URLSearchParams(params)
      remaining.delete('session_id')
      remaining.delete('payment')
      setParams(remaining, { replace: true })
    }
    void check(1)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [sessionId, userId, updateUser, queryClient, params, setParams, showToast, t])

  const { data: packages, isLoading: packagesLoading } = useQuery({
    queryKey: ['creditPackages'],
    queryFn: creditApi.getPackages,
  })

  const { data: transactions, isFetching: isTransactionsFetching } = useQuery({
    queryKey: ['credits', 'history', transactionPage],
    queryFn: () => creditApi.getHistory(10, transactionPage),
  })

  const purchaseMutation = useMutation({
    mutationFn: creditApi.purchase,
    onSuccess: async (data) => {
      // Check if payment was completed directly (demo mode)
      if (data.status === 'completed') {
        showToast('success', t('credits.creditsAdded'))
        queryClient.invalidateQueries({ queryKey: ['credits'] })
        // Refresh user data
        const userData = await authApi.getMe()
        updateUser(userData)
      } else if (data.gwUrl) {
        // Redirect to GoPay
        window.location.href = data.gwUrl
      } else {
        // Fallback: simulate payment (GoPay not implemented yet)
        try {
          await creditApi.simulatePayment(data.paymentId)
          showToast('success', t('credits.creditsAdded'))
          queryClient.invalidateQueries({ queryKey: ['credits'] })
          const userData = await authApi.getMe()
          updateUser(userData)
        } catch {
          showToast('error', t('credits.purchaseFailed'))
        }
      }
      setPurchasingId(null)
    },
    onError: () => {
      showToast('error', t('errors.somethingWrong'))
      setPurchasingId(null)
    },
  })

  const handlePurchase = (packageId: string) => {
    setPurchasingId(packageId)
    purchaseMutation.mutate(packageId)
  }

  const handleReceiptDownload = async (transactionId: string) => {
    try {
      const blob = await creditApi.getReceipt(transactionId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `receipt-${transactionId}.html`
      link.click()
      URL.revokeObjectURL(url)
    } catch {
      showToast('error', t('errors.somethingWrong'))
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <h1 className="text-2xl font-heading font-bold text-neutral-900 dark:text-white">
        {t('credits.buyCredits')}
      </h1>

      {/* Current balance */}
      <Card variant="elevated" className="bg-gradient-to-br from-primary-500 to-primary-600 text-white">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-white/80">{t('credits.balance')}</p>
            <p className="text-4xl font-heading font-bold mt-1">{user?.credits || 0}</p>
          </div>
          <CreditCard size={48} className="text-white/30" />
        </div>
      </Card>

      {/* Packages */}
      <div>
        <h2 className="text-lg font-heading font-semibold text-neutral-900 dark:text-white mb-4">
          {t('credits.packages')}
        </h2>

        {packagesLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : (
          <div className="grid items-stretch gap-4 sm:grid-cols-2">
            {packages?.map((pkg) => {
              const pricePerCredit = pkg.credits > 0 ? pkg.priceCzk / pkg.credits : 0
              const isBestValue = pkg.highlightType === 'BEST_VALUE'
              const isBestSeller = pkg.highlightType === 'BEST_SELLER'

              return (
                <Card
                  key={pkg.id}
                  variant="bordered"
                  className={`relative flex h-full flex-col ${
                    isBestValue
                      ? 'border-green-500 dark:border-green-500 ring-1 ring-green-500/20'
                      : isBestSeller
                        ? 'border-amber-500 dark:border-amber-500 ring-1 ring-amber-500/20'
                        : ''
                  }`}
                >
                  <div className="flex h-full flex-col text-center pt-2">
                    {/* Highlight badges - reserve space for consistent card heights */}
                    <div className="mb-2 min-h-[24px]">
                      {isBestValue && (
                        <Badge
                          variant="success"
                          className="inline-flex items-center gap-1"
                        >
                          <TrendingUp size={12} />
                          {t('admin.bestValue')}
                        </Badge>
                      )}
                      {isBestSeller && (
                        <Badge
                          variant="warning"
                          className="inline-flex items-center gap-1"
                        >
                          <Star size={12} />
                          {t('admin.bestSeller')}
                        </Badge>
                      )}
                    </div>

                    <p className="text-3xl font-heading font-bold text-neutral-900 dark:text-white">
                      {formatCredits(pkg.credits, i18n.language)}
                    </p>
                    <p
                      className="text-sm text-neutral-500 dark:text-neutral-400 truncate"
                      title={i18n.language === 'cs' ? pkg.nameCs : pkg.nameEn || pkg.nameCs}
                    >
                      {i18n.language === 'cs' ? pkg.nameCs : pkg.nameEn || pkg.nameCs}
                    </p>

                    {/* Discount percentage */}
                    {pkg.discountPercent && pkg.discountPercent > 0 && (
                      <div className="flex items-center justify-center gap-1 mt-2">
                        <span className="text-sm font-medium text-green-600 dark:text-green-400">
                          {t('credits.savePercent', { percent: pkg.discountPercent })}
                        </span>
                      </div>
                    )}

                    <div className="mt-4 py-3 border-t border-neutral-100 dark:border-dark-border">
                      <p className="text-2xl font-bold text-neutral-900 dark:text-white">
                        {formatCurrency(pkg.priceCzk)}
                      </p>
                      <p className="text-sm text-neutral-500 dark:text-neutral-400">
                        {formatCurrency(Math.round(pricePerCredit))}{t('admin.perCredit')}
                      </p>
                    </div>

                    <Button
                      className="mt-auto w-full"
                      variant={(isBestValue || isBestSeller) ? 'primary' : 'secondary'}
                      onClick={() => handlePurchase(pkg.id)}
                      isLoading={purchasingId === pkg.id && purchaseMutation.isPending}
                    >
                      {t('common.buy')}
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {/* Transaction history */}
      <div>
        <h2 className="text-lg font-heading font-semibold text-neutral-900 dark:text-white mb-4">
          {t('credits.history')}
        </h2>

        <Card variant="bordered" padding="none">
          {transactions && transactions.content.length > 0 ? (
            <div className="divide-y divide-neutral-100 dark:divide-dark-border">
              {transactions.content.map((transaction) => (
                <div key={transaction.id} className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center ${
                        transaction.amount > 0
                          ? 'bg-green-100 dark:bg-green-900/30'
                          : 'bg-red-100 dark:bg-red-900/30'
                      }`}
                    >
                      {transaction.amount > 0 ? (
                        <Check size={16} className="text-green-600" />
                      ) : (
                        <CreditCard size={16} className="text-red-600" />
                      )}
                    </div>
                    <div>
                      <p className="font-medium text-neutral-900 dark:text-white">
                        {t(`credits.${transaction.type}`)}
                      </p>
                      <p className="text-sm text-neutral-500 dark:text-neutral-400">
                        {new Date(transaction.createdAt).toLocaleDateString(i18n.language)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {transaction.type === 'purchase' && transaction.amount > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Download size={16} />}
                        onClick={() => handleReceiptDownload(transaction.id)}
                        className="min-h-[36px]"
                      >
                        {t('receipts.download')}
                      </Button>
                    )}
                    <span
                      className={`font-semibold ${
                        transaction.amount > 0
                          ? 'text-green-600 dark:text-green-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {transaction.amount > 0 ? '+' : ''}
                      {transaction.amount}
                    </span>
                  </div>
                </div>
              ))}
              <div className="px-4 pb-4">
                <Pagination
                  page={transactions.page}
                  totalPages={transactions.totalPages}
                  totalElements={transactions.totalElements}
                  size={transactions.size}
                  onPageChange={setTransactionPage}
                  isLoading={isTransactionsFetching}
                />
              </div>
            </div>
          ) : (
            <p className="text-center py-8 text-neutral-500 dark:text-neutral-400">
              {t('credits.noTransactions')}
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}
