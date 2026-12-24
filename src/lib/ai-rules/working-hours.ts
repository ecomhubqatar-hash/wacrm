import { zonedDayKey, zonedDayStart } from '@/lib/ai/usage-days'
import type { AlertSettings } from './types'

const MINUTE = 60_000

type Hours = Pick<AlertSettings, 'timezone' | 'work_days' | 'work_start' | 'work_end'>

function nextDay(day: string, by = 1): string {
  return new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10)
}

/** Minutes between two moments that fall inside working hours. */
export function workingMinutes(from: Date, to: Date, hours: Hours): number {
  const { timezone, work_days, work_start, work_end } = hours
  // Same start and end means open all day.
  const length = work_end > work_start ? work_end - work_start : work_end + 1440 - work_start
  const lastDay = zonedDayKey(to, timezone)

  let total = 0
  // A shift that runs past midnight belongs to the day it started on.
  for (let day = nextDay(zonedDayKey(from, timezone), -1); day <= lastDay; day = nextDay(day)) {
    if (!work_days.includes(new Date(day).getUTCDay())) continue
    const opens = zonedDayStart(day, timezone).getTime() + work_start * MINUTE
    const closes = opens + length * MINUTE
    total += Math.max(0, Math.min(closes, to.getTime()) - Math.max(opens, from.getTime()))
  }
  return total / MINUTE
}
