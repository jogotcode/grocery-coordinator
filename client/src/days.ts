/** Days as `YYYY-MM-DD`, in this device's time zone. */
const two = (n: number) => String(n).padStart(2, '0')

export const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`

const dayOf = (day: string, offset = 0) => {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  return new Date(year, month - 1, date + offset)
}

/** "Dec 20", with the year when it is not this one. */
export const shortDay = (day: string, today = localDay()) => dayOf(day).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
})

export function shopDay(day: string, today = localDay()) {
  if (day === today) return 'today'
  return day === localDay(dayOf(today, -1)) ? 'yesterday' : shortDay(day, today)
}
