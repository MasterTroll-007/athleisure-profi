import { useEffect } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { authApi, creditApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'

const balanceKey = (userId: string | undefined) => ['credits', 'balance', userId]

export function useCreditBalance(checkoutReturn = false) {
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const userId = user?.role === 'client' ? user.id : undefined

  useQuery({
    queryKey: balanceKey(userId),
    enabled: !!userId,
    initialData: user?.credits,
    // Checkout already refreshes the profile once settlement is confirmed.
    refetchOnMount: !checkoutReturn,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      const { user: before, updateUser } = useAuthStore.getState()
      const result = await creditApi.getBalance(signal)
      // Avoid replaying an old balance over a refund, profile update or new session.
      const current = useAuthStore.getState().user
      if (signal.aborted || !before || before !== current || before.id !== userId || result.userId !== userId) {
        return current && current.id === userId ? current.credits : null
      }
      if (result.balance !== before.credits) {
        updateUser({ ...before, credits: result.balance })
      }
      return result.balance
    },
  })

  // React Query handles tab visibility. Switching between visible windows only fires focus.
  useEffect(() => {
    if (!userId) return
    const refresh = () => {
      void queryClient.refetchQueries({ queryKey: ['credits'], type: 'active' }, { cancelRefetch: false })
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [queryClient, userId])
}

export async function refreshAfterCreditChange(queryClient: QueryClient, userId: string | undefined) {
  const { user, updateUser } = useAuthStore.getState()
  if (!user || user.id !== userId) return false
  void queryClient.cancelQueries({ queryKey: balanceKey(userId) })
  void queryClient.invalidateQueries({ queryKey: ['credits', 'history', userId] })
  const current = await authApi.getMe()
  const latest = useAuthStore.getState().user
  if (current.id !== userId || latest?.id !== userId) return false
  // A concurrent refresh may already have applied this change. Still finish checkout.
  if (latest === user) {
    updateUser(current)
    queryClient.setQueryData(balanceKey(userId), current.credits)
  }
  return true
}
