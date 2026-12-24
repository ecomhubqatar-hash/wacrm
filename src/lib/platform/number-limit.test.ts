import { describe, expect, it } from 'vitest'

import {
  isNumberLimitError,
  loadNumberLimit,
  numberLimit,
  parseExtraNumbers,
} from './number-limit'

const dbReturning = (result: { data: unknown; error: unknown }) => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => result }
  return { from: () => query } as unknown as Parameters<typeof loadNumberLimit>[0]
}

describe('numberLimit', () => {
  it('is 1 for a client with no plan row', () => {
    expect(numberLimit(null)).toBe(1)
  })

  it('adds paid and free extras to the included numbers', () => {
    expect(
      numberLimit({ included_numbers: 1, paid_extra_numbers: 2, free_extra_numbers: 3 }),
    ).toBe(6)
  })
})

describe('loadNumberLimit', () => {
  it('uses the default when there is no row', async () => {
    expect(await loadNumberLimit(dbReturning({ data: null, error: null }), 'a')).toBe(1)
  })

  it('is unknown, not zero, when the table cannot be read', async () => {
    const db = dbReturning({ data: null, error: { message: 'relation does not exist' } })
    expect(await loadNumberLimit(db, 'a')).toBeNull()
  })
})

describe('parseExtraNumbers', () => {
  it.each([0, 1, 1000])('accepts %s', (n) => expect(parseExtraNumbers(n)).toBe(n))
  it.each([-1, 1.5, 1001, '2', null, NaN])('rejects %s', (n) =>
    expect(parseExtraNumbers(n)).toBeNull(),
  )
})

it('recognises the database trigger error', () => {
  expect(isNumberLimitError({ message: 'whatsapp_number_limit_reached' })).toBe(true)
  expect(isNumberLimitError({ message: 'duplicate key' })).toBe(false)
  expect(isNumberLimitError(null)).toBe(false)
})
