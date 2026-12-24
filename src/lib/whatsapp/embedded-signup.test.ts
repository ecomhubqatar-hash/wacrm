import { afterEach, expect, it, vi } from 'vitest'

import { findSignupPhoneNumber } from './embedded-signup'

afterEach(() => vi.unstubAllGlobals())

const find = (numbers: unknown[], exclude: string[] = [], businessApp = true) => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: numbers })))
  return findSignupPhoneNumber({ wabaId: '1', accessToken: 't', businessApp, exclude })
}

it('picks the one phone app number that is not connected yet', async () => {
  const numbers = [
    { id: '10', is_on_biz_app: true },
    { id: '11', is_on_biz_app: true },
    { id: '12', is_on_biz_app: false },
  ]
  expect(await find(numbers, ['10'])).toBe('11')
})

it('refuses to guess between several, or none', async () => {
  expect(await find([{ id: '10' }, { id: '11' }], [], false)).toBeNull()
  expect(await find([])).toBeNull()
})
