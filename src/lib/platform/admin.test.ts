import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  admin: { data: { user_id: 'u1' } as unknown, error: null as unknown },
  login: { data: true as unknown, error: null as unknown },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    rpc: async () => h.login,
  }),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => h.admin }) }) }),
  }),
}))

import { getPlatformAdminId, requirePlatformAdmin } from './admin'

beforeEach(() => {
  h.user = { id: 'u1' }
  h.admin = { data: { user_id: 'u1' }, error: null }
  h.login = { data: true, error: null }
})

describe('platform admin', () => {
  it('lets the owner in', async () => {
    expect(await requirePlatformAdmin()).toBe('u1')
    expect(await getPlatformAdminId()).toBe('u1')
  })

  it('refuses everyone else', async () => {
    h.admin = { data: null, error: null }
    await expect(requirePlatformAdmin()).rejects.toMatchObject({ status: 403 })
    h.user = null
    await expect(requirePlatformAdmin()).rejects.toMatchObject({ status: 401 })
    expect(await getPlatformAdminId()).toBeNull()
  })

  it('refuses the owner until the login is finished', async () => {
    h.login = { data: null, error: { code: '42501' } }
    await expect(requirePlatformAdmin()).rejects.toMatchObject({ status: 403 })
    expect(await getPlatformAdminId()).toBeNull()
  })

  it('works before login codes exist', async () => {
    h.login = { data: null, error: { code: 'PGRST202' } }
    expect(await requirePlatformAdmin()).toBe('u1')
  })
})
