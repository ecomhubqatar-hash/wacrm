import { describe, expect, it } from 'vitest'

import {
  addDays,
  daysUntil,
  formatDay,
  isOpen,
  isWorkspaceOpen,
  monthlyAmount,
  planState,
  type PlanAccess,
} from './plan'

const NOW = new Date('2027-01-10T22:30:00Z')
const until = (paid_until: string | null): PlanAccess => ({ status: 'active', paid_until })

describe('planState', () => {
  it('stays open through the last paid day, then 7 grace days, then locks', () => {
    expect(planState(until('2027-01-10'), NOW)).toBe('active')
    expect(planState(until('2027-01-09'), NOW)).toBe('late')
    expect(planState(until('2027-01-03'), NOW)).toBe('late')
    expect(planState(until('2027-01-02'), NOW)).toBe('locked')
  })

  it('never ends without an end date', () => {
    expect(planState(until(null), NOW)).toBe('active')
    expect(planState(null, NOW)).toBe('active')
  })

  it('keeps pending and locked closed whatever the date says', () => {
    for (const status of ['pending', 'locked'] as const) {
      const state = planState({ status, paid_until: '2030-01-01' }, NOW)
      expect(state).toBe(status)
      expect(isOpen(state)).toBe(false)
    }
  })
})

it('moves and shows dates without shifting the day', () => {
  expect(addDays('2027-01-28', 7)).toBe('2027-02-04')
  expect(daysUntil('2027-01-13', NOW)).toBe(3)
  expect(formatDay('2027-01-13', 'en')).toBe('Jan 13, 2027')
})

describe('monthlyAmount', () => {
  const prices = { monthly_price: 200, extra_number_price: 50 }
  it('adds the paid extra numbers', () => {
    expect(monthlyAmount(prices, 0)).toBe(200)
    expect(monthlyAmount(prices, 2)).toBe(300)
  })
  it('is unknown while a needed price is missing', () => {
    expect(monthlyAmount({ ...prices, monthly_price: null }, 0)).toBeNull()
    expect(monthlyAmount({ ...prices, extra_number_price: null }, 0)).toBe(200)
    expect(monthlyAmount({ ...prices, extra_number_price: null }, 1)).toBeNull()
  })
})

describe('isWorkspaceOpen', () => {
  const db = (result: { data: unknown; error: unknown }) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => result }
    return { from: () => q } as unknown as Parameters<typeof isWorkspaceOpen>[0]
  }
  it('follows the plan, and stays open when it cannot be read', async () => {
    expect(await isWorkspaceOpen(db({ data: { status: 'locked' }, error: null }), 'a')).toBe(false)
    expect(await isWorkspaceOpen(db({ data: until(null), error: null }), 'a')).toBe(true)
    expect(await isWorkspaceOpen(db({ data: null, error: { code: '42703' } }), 'a')).toBe(true)
  })
})
