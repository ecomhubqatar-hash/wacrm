import { describe, expect, it } from 'vitest'
import { loadWhatsAppConfig } from './account-config'

type Row = Record<string, unknown>

/** Tiny fake: records filters and answers from in-memory tables. */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: [string, unknown][] = []
      const rows = () =>
        (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v))
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => {
          filters.push([k, v])
          return b
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        single: async () => {
          const r = rows()
          return r.length === 1
            ? { data: r[0], error: null }
            : { data: null, error: { message: 'not one row' } }
        },
      }
      return b
    },
  }
}

const DEFAULT = { id: 'cfg-a', account_id: 'acct', is_default: true, phone_number_id: '111' }
const SECOND = { id: 'cfg-b', account_id: 'acct', is_default: false, phone_number_id: '222' }

describe('loadWhatsAppConfig (multiple numbers, migration 061)', () => {
  it('uses the number the conversation is pinned to', async () => {
    const db = fakeDb({
      whatsapp_config: [DEFAULT, SECOND],
      conversations: [{ id: 'conv', account_id: 'acct', whatsapp_config_id: 'cfg-b' }],
    })
    expect((await loadWhatsAppConfig(db, 'acct', 'conv'))?.id).toBe('cfg-b')
  })

  it('falls back to the default when the conversation has no number', async () => {
    const db = fakeDb({
      whatsapp_config: [DEFAULT, SECOND],
      conversations: [{ id: 'conv', account_id: 'acct', whatsapp_config_id: null }],
    })
    expect((await loadWhatsAppConfig(db, 'acct', 'conv'))?.id).toBe('cfg-a')
  })

  it('ignores a pinned number from another account', async () => {
    const db = fakeDb({
      whatsapp_config: [DEFAULT, { ...SECOND, account_id: 'other' }],
      conversations: [{ id: 'conv', account_id: 'acct', whatsapp_config_id: 'cfg-b' }],
    })
    expect((await loadWhatsAppConfig(db, 'acct', 'conv'))?.id).toBe('cfg-a')
  })

  it('uses the default when no conversation is given', async () => {
    const db = fakeDb({ whatsapp_config: [DEFAULT, SECOND] })
    expect((await loadWhatsAppConfig(db, 'acct'))?.id).toBe('cfg-a')
  })

  it('returns null when the account has no number', async () => {
    const db = fakeDb({ whatsapp_config: [] })
    expect(await loadWhatsAppConfig(db, 'acct')).toBeNull()
  })
})
