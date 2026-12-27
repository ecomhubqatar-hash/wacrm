import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { hashApiKey, looksLikeApiKey } from '@/lib/api-keys/keys';

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};

/** Just enough of supabase-js for these queries. */
function from(table: string) {
  const tests: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const query = {
    insert: async (row: Row) => {
      tables[table].push({ id: 'row-1', revoked_at: null, ...row });
      return { error: null };
    },
    update: (values: Row) => ((patch = values), query),
    select: () => query,
    eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), query),
    is: (k: string, v: unknown) => (tests.push((r) => r[k] === v), query),
    gt: (k: string, v: string) => (
      tests.push((r) => (r[k] as string) > v),
      query
    ),
    contains: (k: string, v: string[]) => (
      tests.push((r) => v.every((x) => (r[k] as string[]).includes(x))),
      query
    ),
    maybeSingle: async () => {
      const row = tables[table].find((r) => tests.every((t) => t(r)));
      if (row && patch) Object.assign(row, patch);
      return { data: row ?? null, error: null };
    },
  };
  return query;
}
const db = { from } as never;
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({ from }),
}));

const {
  callbackUrl,
  isAllowedCallback,
  parseConnectRequest,
  redeemCode,
  refreshConnection,
  startConnection,
  verifyAccessToken,
} = await import('./oauth');

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const params = {
  response_type: 'code',
  client_id: 'claude',
  redirect_uri: CALLBACK,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state: 'a&b',
};
const parse = (changes: Record<string, string> = {}) => {
  const all: Record<string, string> = { ...params, ...changes };
  return parseConnectRequest((name) => all[name]);
};

async function connect() {
  const code = await startConnection(
    db,
    { accountId: 'mine', userId: 'me' },
    parse()!
  );
  const redeem = {
    code,
    clientId: 'claude',
    redirectUri: CALLBACK,
    verifier,
  };
  return { code, redeem };
}

beforeEach(() => {
  vi.useRealTimers();
  tables.api_keys = [];
  tables.account_plans = [];
  tables.profiles = [
    { user_id: 'me', account_id: 'mine', account_role: 'owner' },
  ];
  tables.platform_admins = [{ user_id: 'me' }];
});

describe('what Claude asks for', () => {
  it.each([
    CALLBACK,
    'http://localhost:3118/callback',
    'http://127.0.0.1/callback',
  ])('sends a code to %s', (uri) => expect(isAllowedCallback(uri)).toBe(true));

  it.each([
    'https://evil.example/api/mcp/auth_callback',
    `${CALLBACK}/../x`,
    `${CALLBACK}?x=1`,
    'http://localhost.evil.example/callback',
    'http://localhost:1@evil.example/callback',
    'https://localhost/callback',
  ])('never sends one to %s', (uri) =>
    expect(isAllowedCallback(uri)).toBe(false)
  );

  it.each<Record<string, string>>([
    { code_challenge_method: 'plain' },
    { code_challenge: '' },
    { response_type: 'token' },
    { client_id: 'someone-else' },
    { client_id: 'https://claude.ai.evil.example/x' },
  ])('refuses %j', (change) => expect(parse(change)).toBeNull());

  it('gives the state back unchanged', () => {
    const url = new URL(callbackUrl(parse()!, { code: 'c' }));
    expect(url.searchParams.get('state')).toBe('a&b');
    expect(url.searchParams.get('code')).toBe('c');
  });
});

describe('connecting', () => {
  it('turns a code into a token for that workspace', async () => {
    const { redeem } = await connect();
    const tokens = await redeemCode(redeem);
    const auth = await verifyAccessToken(tokens.access_token);
    expect(auth.extra).toEqual({ accountId: 'mine' });
    expect(tables.api_keys[0].key_hash).toBe(hashApiKey(tokens.refresh_token));
    expect(looksLikeApiKey(tokens.refresh_token)).toBe(false);
  });

  it('takes a code once', async () => {
    const { redeem } = await connect();
    await redeemCode(redeem);
    await expect(redeemCode(redeem)).rejects.toThrow('has ended');
  });

  it.each([
    { verifier: 'w'.repeat(43) },
    { clientId: 'https://claude.ai/other' },
    { redirectUri: 'http://localhost/callback' },
  ])('refuses a code with %j', async (change) => {
    const { redeem } = await connect();
    await expect(redeemCode({ ...redeem, ...change })).rejects.toThrow();
  });

  it('refuses an old code, and a code used as a refresh token', async () => {
    const { code, redeem } = await connect();
    await expect(refreshConnection(code)).rejects.toThrow();
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000 });
    await expect(redeemCode(redeem)).rejects.toThrow();
  });

  it('takes a refresh token once', async () => {
    const { redeem } = await connect();
    const { refresh_token } = await redeemCode(redeem);
    await refreshConnection(refresh_token);
    await expect(refreshConnection(refresh_token)).rejects.toThrow();
  });
});

describe('every request', () => {
  it.each<[string, () => void]>([
    ['disconnected', () => (tables.api_keys[0].revoked_at = 'now')],
    ['a client', () => (tables.platform_admins = [])],
    ['in another workspace', () => (tables.profiles[0].account_id = 'other')],
    ['no admin', () => (tables.profiles[0].account_role = 'agent')],
    ['an API key', () => (tables.api_keys[0].scopes = ['contacts:read'])],
    [
      'locked',
      () => (tables.account_plans = [{ account_id: 'mine', status: 'locked' }]),
    ],
  ])('refuses at once when %s', async (_why, change) => {
    const { redeem } = await connect();
    const { access_token } = await redeemCode(redeem);
    change();
    await expect(verifyAccessToken(access_token)).rejects.toThrow(
      'Connect to the CRM again'
    );
  });

  it('refuses changed and old tokens', async () => {
    const { redeem } = await connect();
    const { access_token } = await redeemCode(redeem);
    await expect(verifyAccessToken(`${access_token}x`)).rejects.toThrow();
    const forged = Buffer.from('{"id":"row-1","exp":9e9}').toString(
      'base64url'
    );
    await expect(
      verifyAccessToken(`wacrm_access_${forged}.${access_token.split('.')[1]}`)
    ).rejects.toThrow();
    vi.useFakeTimers({ now: Date.now() + 61 * 60_000 });
    await expect(verifyAccessToken(access_token)).rejects.toThrow();
  });
});
