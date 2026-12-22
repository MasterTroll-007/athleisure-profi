export function getLocalizedText(
  csText: string,
  enText: string | null | undefined,
  language: string
): string {
  return language === 'cs' ? csText : enText || csText
}

// ISO date-only strings (`YYYY-MM-DD`) are parsed by the ECMAScript `Date`
// constructor as UTC midnight, which shifts the displayed day back by one in
// any timezone west of UTC (e.g. CET/CEST). Append `T00:00:00` so the string
// is parsed as *local* midnight, matching the calendar day the user expects.
function parseDateLocal(date: string): Date {
  // If the string already carries time/tz info, let Date parse it as-is.
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : new Date(date)
}

export function formatDate(date: string, locale = 'cs'): string {
  return parseDateLocal(date).toLocaleDateString(locale, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

export function formatShortDate(date: string, locale = 'cs'): string {
  return parseDateLocal(date).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
  })
}

export function formatTime(time: string | undefined | null): string {
  if (!time) return '--:--'
  // Time comes as "HH:mm:ss" or "HH:mm"
  const parts = time.split(':')
  return `${parts[0]}:${parts[1]}`
}

export function formatDateTime(date: string, time: string, locale = 'cs'): string {
  return `${formatDate(date, locale)} ${formatTime(time)}`
}

export function formatCurrency(amount: number, currency = 'CZK'): string {
  return new Intl.NumberFormat('cs-CZ', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function formatCredits(credits: number, locale = 'cs'): string {
  if (locale === 'en') {
    return credits === 1 ? '1 credit' : `${credits} credits`
  }
  if (credits === 1) return '1 kredit'
  if (credits >= 2 && credits <= 4) return `${credits} kredity`
  return `${credits} kreditů`
}

export function getDayName(dayOfWeek: number, locale = 'cs', format: 'short' | 'long' = 'short'): string {
  // dayOfWeek: 1 = Monday, 7 = Sunday
  const date = new Date(2024, 0, dayOfWeek) // January 2024 starts on Monday
  return date.toLocaleDateString(locale, { weekday: format })
}

export function getRelativeTime(date: string, locale = 'cs'): string {
  const now = new Date()
  const target = new Date(date)
  const diff = target.getTime() - now.getTime()
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  const hours = Math.floor(diff / (1000 * 60 * 60))

  if (locale === 'en') {
    if (days > 1) return `in ${days} days`
    if (days === 1) return 'tomorrow'
    if (hours > 1) return `in ${hours} hours`
    if (hours === 1) return 'in 1 hour'
    return 'soon'
  }

  if (days > 1) return `za ${days} dní`
  if (days === 1) return 'zítra'
  if (hours > 1) return `za ${hours} hodin`
  if (hours === 1) return 'za hodinu'
  return 'brzy'
}
