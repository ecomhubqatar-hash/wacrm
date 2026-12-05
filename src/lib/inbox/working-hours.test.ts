import { describe, expect, it } from 'vitest'
import {
  AWAY_COOLDOWN_MS,
  DEFAULT_WORKING_HOURS,
  isWithinWorkingHours,
  parseWorkingHours,
  pickAwayMessage,
  type AwaySettings,
} from './working-hours'

// 2026-12-05 is a Saturday. Qatar is UTC+3 with no DST.
const qatar = (iso: string) => new Date(`${iso}+03:00`)

const base: AwaySettings = {
  working_hours: DEFAULT_WORKING_HOURS,
  away_message_enabled: true,
  away_message: 'We are closed',
  holiday_message_enabled: true,
  holiday_message: 'Happy holiday',
  holiday_dates: [],
}

describe('isWithinWorkingHours', () => {
  it('is open during the day in the account time zone', () => {
    expect(isWithinWorkingHours(DEFAULT_WORKING_HOURS, qatar('2026-12-05T10:00:00'))).toBe(true)
  })

  it('is closed before opening and at closing time', () => {
    expect(isWithinWorkingHours(DEFAULT_WORKING_HOURS, qatar('2026-12-05T08:59:00'))).toBe(false)
    expect(isWithinWorkingHours(DEFAULT_WORKING_HOURS, qatar('2026-12-05T18:00:00'))).toBe(false)
  })

  it('is closed on a day off', () => {
    // 2026-12-04 is a Friday
    expect(isWithinWorkingHours(DEFAULT_WORKING_HOURS, qatar('2026-12-04T12:00:00'))).toBe(false)
  })

  it('handles shifts that run past midnight', () => {
    const night = {
      timezone: 'Asia/Qatar',
      days: { sat: { open: '20:00', close: '02:00' } },
    }
    expect(isWithinWorkingHours(night, qatar('2026-12-05T23:00:00'))).toBe(true)
    expect(isWithinWorkingHours(night, qatar('2026-12-06T01:30:00'))).toBe(true)
    expect(isWithinWorkingHours(night, qatar('2026-12-06T02:30:00'))).toBe(false)
  })
})

describe('pickAwayMessage', () => {
  it('sends the away message outside hours', () => {
    expect(pickAwayMessage(base, qatar('2026-12-05T22:00:00'), null)).toBe('We are closed')
  })

  it('sends nothing during hours', () => {
    expect(pickAwayMessage(base, qatar('2026-12-05T11:00:00'), null)).toBeNull()
  })

  it('prefers the holiday message on a listed date', () => {
    const s = { ...base, holiday_dates: ['2026-12-05'] }
    expect(pickAwayMessage(s, qatar('2026-12-05T11:00:00'), null)).toBe('Happy holiday')
  })

  it('respects the cooldown', () => {
    const now = qatar('2026-12-05T22:00:00')
    const recent = new Date(now.getTime() - AWAY_COOLDOWN_MS + 60_000).toISOString()
    const old = new Date(now.getTime() - AWAY_COOLDOWN_MS - 60_000).toISOString()
    expect(pickAwayMessage(base, now, recent)).toBeNull()
    expect(pickAwayMessage(base, now, old)).toBe('We are closed')
  })

  it('sends nothing when switched off', () => {
    const s = { ...base, away_message_enabled: false }
    expect(pickAwayMessage(s, qatar('2026-12-05T22:00:00'), null)).toBeNull()
  })
})

describe('parseWorkingHours', () => {
  it('drops bad values', () => {
    const parsed = parseWorkingHours({
      timezone: 'Not/AZone',
      days: { mon: { open: '9am', close: '18:00' }, tue: { open: '09:00', close: '17:30' } },
    })
    expect(parsed?.timezone).toBe('UTC')
    expect(parsed?.days.mon).toBeNull()
    expect(parsed?.days.tue).toEqual({ open: '09:00', close: '17:30' })
  })
})
