import { describe, expect, it } from 'vitest'
import { cleanProfileUpdate } from './meta-channel'

describe('cleanProfileUpdate', () => {
  it('trims and keeps valid fields', () => {
    const r = cleanProfileUpdate({
      about: '  Open 9-6  ',
      email: 'hi@shop.qa',
      websites: ['https://shop.qa', ''],
      vertical: 'RETAIL',
    })
    expect(r).toEqual({
      ok: true,
      patch: { about: 'Open 9-6', email: 'hi@shop.qa', websites: ['https://shop.qa'], vertical: 'RETAIL' },
    })
  })

  it('rejects over-long about, bad email, 3 websites and unknown category', () => {
    expect(cleanProfileUpdate({ about: 'x'.repeat(140) })).toEqual({ ok: false, error: 'aboutTooLong' })
    expect(cleanProfileUpdate({ email: 'nope' })).toEqual({ ok: false, error: 'emailInvalid' })
    expect(
      cleanProfileUpdate({ websites: ['https://a.qa', 'https://b.qa', 'https://c.qa'] }),
    ).toEqual({ ok: false, error: 'tooManyWebsites' })
    expect(cleanProfileUpdate({ websites: ['shop.qa'] })).toEqual({ ok: false, error: 'websiteInvalid' })
    expect(cleanProfileUpdate({ vertical: 'CASINO' })).toEqual({ ok: false, error: 'verticalInvalid' })
  })
})
