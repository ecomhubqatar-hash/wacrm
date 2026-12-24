import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_LIMIT_MS, isIdle, markUsed } from './idle'

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  })
})

describe('automatic logout', () => {
  it('counts from the last use', () => {
    markUsed('s1', 1000)
    expect(isIdle('s1', 1000 + IDLE_LIMIT_MS)).toBe(false)
    expect(isIdle('s1', 1001 + IDLE_LIMIT_MS)).toBe(true)
  })
  it('never ends a login it has no mark for', () => {
    expect(isIdle('s1')).toBe(false)
    markUsed('old', 1000)
    expect(isIdle('new', 1000 + 2 * IDLE_LIMIT_MS)).toBe(false)
  })
})
