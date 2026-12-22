import { useEffect } from 'react'
import { QueryObserver, queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { creditApi } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'

function balanceQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['credits', 'balance', userId],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { user: before, updateUser } = useAuthStore.getState()
      if (!before || before.id !== userId) return null
      const result = await creditApi.getBalance(signal)
      if (result.userId !== userId) return null
      // Avoid replaying an old balance over a refund, profile update or new session.
      const current = useAuthStore.getState().user
      if (signal.aborted || before !== current) {
        return current?.id === userId ? current.credits : null
      }
      if (result.balance !== before.credits) {
        updateUser({ ...before, credits: result.balance })
      }
      return result.balance
    },
  })
}

export function useCreditBalance(checkoutReturn = false) {
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const userId = user?.role === 'client' ? user.id : undefined

  useQuery({
    ...balanceQuery(userId),
    enabled: !!userId,
    initialData: user?.credits,
    // Checkout refreshes the balance once settlement is confirmed.
    refetchOnMount: !checkoutReturn,
    refetchOnWindowFocus: true,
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
  const { user } = useAuthStore.getState()
  if (user?.role !== 'client' || user.id !== userId) return false
  const query = balanceQuery(userId)
  void queryClient.cancelQueries({ queryKey: query.queryKey })
  void queryClient.invalidateQueries({ queryKey: ['credits', 'history', userId] })

  // Keep this read alive if the last page observing the balance unmounts.
  const observer = new QueryObserver(queryClient, { ...query, enabled: false, retry: false })
  const unsubscribe = observer.subscribe(() => {})
  const { data } = await observer.refetch({ throwOnError: true }).finally(unsubscribe)
  return data != null && useAuthStore.getState().user?.id === userId
}
