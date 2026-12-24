import { describe, expect, it } from 'vitest'

import {
  addDays,
  addonUntilRenewal,
  creditMonth,
  daysUntil,
  formatDay,
  hasAiAddon,
  loadAiAccess,
  isOpen,
  isWorkspaceOpen,
  periodAmount,
  trialDaysLeft,
  planState,
  type AiAddon,
  type PlanAccess,
  creditLevel,
} from './plan'

const NOW = new Date('2027-01-10T22:30:00Z')
const until = (paid_until: string | null): PlanAccess => ({
  status: 'active',
  paid_until,
  trial_ends_at: null,
})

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
      const state = planState({ status, paid_until: '2030-01-01', trial_ends_at: null }, NOW)
      expect(state).toBe(status)
      expect(isOpen(state)).toBe(false)
    }
  })
})

describe('free trial', () => {
  const trial = (trial_ends_at: string | null): PlanAccess => ({
    status: 'trial',
    paid_until: null,
    trial_ends_at,
  })
  it('closes the moment it ends, without grace days', () => {
    expect(planState(trial('2027-01-10T22:30:01+00:00'), NOW)).toBe('trial')
    expect(planState(trial('2027-01-10T22:30:00+00:00'), NOW)).toBe('trial_ended')
    expect(planState(trial(null), NOW)).toBe('trial_ended')
    expect(isOpen('trial')).toBe(true)
    expect(isOpen('trial_ended')).toBe(false)
  })
  it('counts a started day as a whole one', () => {
    expect(trialDaysLeft('2027-01-13T22:30:00Z', NOW)).toBe(3)
    expect(trialDaysLeft('2027-01-10T23:00:00Z', NOW)).toBe(1)
    expect(trialDaysLeft('2027-01-09T23:00:00Z', NOW)).toBe(0)
  })
  it('has no AI, not even with a pack or credits', async () => {
    const plan = {
      ...trial('2999-01-01T00:00:00Z'),
      ai_agent: 'included',
      ai_addon: 'paid',
      ai_extra_credits: 300,
    }
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: plan, error: null }) }
    const db = { from: () => q } as unknown as Parameters<typeof loadAiAccess>[0]
    expect((await loadAiAccess(db, 'a', 'agent')).unlocked).toBe(false)
    expect((await loadAiAccess(db, 'a', 'pack')).unlocked).toBe(false)
    expect(await isWorkspaceOpen(db, 'a')).toBe(true)
  })
})

it('moves and shows dates without shifting the day', () => {
  expect(addDays('2027-01-28', 7)).toBe('2027-02-04')
  expect(creditMonth(NOW)).toBe('2027-01-01')
  expect(daysUntil('2027-01-13', NOW)).toBe(3)
  expect(formatDay('2027-01-13', 'en')).toBe('Jan 13, 2027')
})

describe('periodAmount', () => {
  const prices = { yearly_price: 200, monthly_price: 20, extra_number_price: 50 }
  const packs = [{ id: 'p1', name: 'Small', monthly_credits: 2000, yearly_price: 100 }]
  const plan = (paid_extra_numbers: number, ai_addon: AiAddon = 'off') => ({
    paid_extra_numbers,
    ai_addon,
    ai_pack_id: ai_addon === 'off' ? null : 'p1',
  })
  it('adds the paid extra numbers and paid AI, but not free AI', () => {
    expect(periodAmount('yearly', prices, packs, plan(0))).toBe(200)
    expect(periodAmount('yearly', prices, packs, plan(2))).toBe(300)
    expect(periodAmount('yearly', prices, packs, plan(2, 'paid'))).toBe(400)
    expect(periodAmount('yearly', prices, packs, plan(2, 'free'))).toBe(300)
  })
  it('is unknown while a needed price is missing', () => {
    expect(periodAmount('yearly', { ...prices, yearly_price: null }, packs, plan(0))).toBeNull()
    expect(periodAmount('yearly', { ...prices, extra_number_price: null }, packs, plan(0))).toBe(200)
    expect(periodAmount('yearly', { ...prices, extra_number_price: null }, packs, plan(1))).toBeNull()
    expect(periodAmount('yearly', prices, [], plan(0, 'paid'))).toBeNull()
    expect(periodAmount('monthly', { ...prices, monthly_price: null }, packs, plan(0))).toBeNull()
  })
  it('charges a twelfth of the yearly add-ons when paid monthly', () => {
    expect(periodAmount('monthly', prices, packs, plan(0))).toBe(20)
    expect(periodAmount('monthly', prices, packs, plan(1, 'paid'))).toBe(32.5)
  })
})

it('charges add-ons bought mid-year for the months left', () => {
  const left = (date: string) => addonUntilRenewal(1200, date, NOW)
  expect(left('2028-01-10')).toEqual({ months: 12, amount: 1200 })
  expect(left('2027-07-01')).toEqual({ months: 6, amount: 600 })
  // A client who just paid for one month owes one month, also in a long one.
  expect(left('2027-02-10')).toEqual({ months: 1, amount: 100 })
  expect(left('2027-01-11')).toEqual({ months: 1, amount: 100 })
  expect(left('2027-01-09')).toEqual({ months: 0, amount: 0 })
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

  it('allows AI rules only with a pack or trial credits, and an open workspace', async () => {
    const ai = (plan: object | null) => hasAiAddon(db({ data: plan, error: null }), 'a')
    expect(await ai({ ...until(null), ai_addon: 'paid' })).toBe(true)
    expect(await ai({ ...until(null), ai_addon: 'free' })).toBe(true)
    expect(await ai({ ...until(null), ai_addon: 'off' })).toBe(false)
    expect(await ai({ ...until(null), ai_addon: 'trial', ai_extra_credits: 1 })).toBe(true)
    expect(await ai({ ...until(null), ai_addon: 'trial', ai_extra_credits: 0 })).toBe(false)
    expect(await ai({ status: 'locked', paid_until: null, ai_addon: 'paid' })).toBe(false)
    expect(await ai(null)).toBe(false)
    expect(await hasAiAddon(db({ data: null, error: { code: '42703' } }), 'a')).toBe(true)
  })
})

it('gives the AI agent to every open workspace', async () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: plan, error: null }) }
  let plan: object = { ...until(null), ai_agent: 'included', ai_addon: 'off' }
  const db = { from: () => q } as unknown as Parameters<typeof loadAiAccess>[0]
  expect(await loadAiAccess(db, 'a', 'agent')).toEqual({ unlocked: true, managed: true })
  plan = { ...until(null), ai_agent: 'own_key', ai_addon: 'trial', ai_extra_credits: 5 }
  expect(await loadAiAccess(db, 'a', 'agent')).toEqual({ unlocked: true, managed: false })
  expect(await loadAiAccess(db, 'a', 'pack')).toEqual({ unlocked: true, managed: true })
  plan = { status: 'locked', paid_until: null, ai_agent: 'included', ai_addon: 'paid' }
  expect((await loadAiAccess(db, 'a', 'agent')).unlocked).toBe(false)
})

it('warns at 80% of the monthly credits, and stops when an answer no longer fits', () => {
  const level = (used: number, extra = 0) => creditLevel('agent', { monthly: 100, used, extra })
  expect(level(79)).toBe('ok')
  expect(level(80)).toBe('low')
  expect(level(80, 50)).toBe('ok')
  expect(level(99)).toBe('out')
  expect(level(100, 2)).toBe('ok')
  // A rule check takes 1, so the last credit still counts.
  expect(creditLevel('pack', { monthly: 0, used: 0, extra: 1 })).toBe('ok')
  expect(creditLevel('pack', { monthly: 0, used: 0, extra: 0 })).toBe('out')
})
