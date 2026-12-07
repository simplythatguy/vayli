/** Local calendar day of a timestamp, "YYYY-MM-DD". */
export function dayKey(time: number): string {
  const date = new Date(time)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** Timestamp of the next local midnight after `time`. */
export function endOfDay(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime()
}

export const DAY_MS = 24 * 60 * 60 * 1000
