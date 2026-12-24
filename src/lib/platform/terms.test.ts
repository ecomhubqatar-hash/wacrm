import { expect, it } from 'vitest'

import { needsTerms, TERMS_VERSION } from './terms'

it('asks new clients, and only admins again for a newer version', () => {
  expect(needsTerms(null, true)).toBe(false)
  expect(needsTerms({ terms_required: false, terms_version: null }, true)).toBe(false)
  expect(needsTerms({ terms_required: true, terms_version: null }, true)).toBe(true)
  expect(needsTerms({ terms_required: true, terms_version: null }, false)).toBe(true)
  expect(needsTerms({ terms_required: true, terms_version: 'old' }, true)).toBe(true)
  expect(needsTerms({ terms_required: true, terms_version: 'old' }, false)).toBe(false)
  expect(needsTerms({ terms_required: true, terms_version: TERMS_VERSION }, true)).toBe(false)
})
