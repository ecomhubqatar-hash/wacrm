import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  finished: true,
  answer: { data: 'known' as string | null, error: null as { code: string; message: string } | null },
  calls: [] as Record<string, unknown>[],
  cookie: undefined as string | undefined,
  set: [] as string[],
  mails: [] as { to: string; text: string }[],
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (h.cookie ? { value: h.cookie } : undefined),
    set: (_name: string, value: string) => h.set.push(value),
  }),
}))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => fn() }))
vi.mock('@/lib/auth/login-codes', () => ({
  requireFinishedLogin: async () => {
    if (!h.finished) throw new Error('forbidden')
    return { userId: 'u1', sessionId: 's1', email: 'sara@example.com' }
  },
}))
vi.mock('@/lib/email/smtp', () => ({
  smtpConfig: () => ({}),
  sendMail: async (_c: unknown, mail: { to: string; text: string }) => void h.mails.push(mail),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    rpc: async (_fn: string, args: Record<string, unknown>) => {
      h.calls.push(args)
      return h.answer
    },
  }),
}))

import { describeDevice, noteLogin } from './login-devices'

const login = () =>
  noteLogin(
    new Request('http://x', {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537 Chrome/140 Safari/537',
        'x-vercel-ip-country': 'QA',
      },
    }),
  )

beforeEach(() => {
  Object.assign(h, { finished: true, answer: { data: 'known', error: null }, calls: [], cookie: undefined, set: [], mails: [] })
})

describe('noteLogin', () => {
  it('emails the person about a new device only', async () => {
    await login()
    expect(h.mails).toEqual([])
    h.answer.data = 'new'
    await login()
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0].to).toBe('sara@example.com')
    expect(h.mails[0].text).toContain('Chrome · Windows, Qatar')
  })

  it('remembers the browser and sends the database only a hash', async () => {
    h.cookie = 'a'.repeat(64)
    await login()
    expect(h.set).toEqual([h.cookie])
    expect(h.calls[0].p_device_hash).not.toBe(h.cookie)
  })

  it('does nothing until the login is finished, or before the migration', async () => {
    h.finished = false
    await login()
    expect(h.calls).toEqual([])
    h.finished = true
    h.answer = { data: null, error: { code: 'PGRST202', message: '' } }
    await login()
    expect(h.set).toEqual([])
  })
})

describe('describeDevice', () => {
  it('names the usual ones', () => {
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19 Safari/604')).toBe('Safari · iPhone')
    expect(describeDevice('Mozilla/5.0 (Linux; Android 16) SamsungBrowser/28 Chrome/130 Safari/537')).toBe('Samsung Internet · Android')
    expect(describeDevice('curl/8')).toBe('?')
  })
})
