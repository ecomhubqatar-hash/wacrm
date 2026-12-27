// ============================================================
// Letting Claude into one workspace: the sign-in half of /api/mcp.
//
// Only for the people who run this install (platform_admins), not for
// clients: they have the AI agent and AI packs.
//
// Claude sends the person to /connect-claude, they say yes, and Claude
// swaps the one-time code for its own keys (OAuth 2.1 with PKCE).
//
// A connection is a row in `api_keys` with the scope `mcp:read`, so it is
// listed, logged and revoked like an API key. Its `key_hash` holds the one
// credential that can be swapped right now: first the code, afterwards the
// newest refresh token. Swapping replaces the hash in the same statement
// that checks it, so each works once. None of them start with the API key
// prefix, so they open nothing under /api/v1.
//
// The access token is signed and short-lived, but every request still
// reads the row: revoking, or the person no longer running the install,
// works at once.
// ============================================================

import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import type { AuthInfo } from '@modelcontextprotocol/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { hashApiKey } from '@/lib/api-keys/keys';
import { hasMinRole, isAccountRole } from '@/lib/auth/roles';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { isWorkspaceOpen } from '@/lib/platform/plan';

import { MCP_SCOPE } from './scope';

const CODE_SECONDS = 5 * 60;
const ACCESS_SECONDS = 60 * 60;
/** A connection nobody uses for this long ends by itself. */
const IDLE_DAYS = 90;

const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
/** The id handed to a client that registers. What protects is the callback. */
export const REGISTERED_CLIENT_ID = 'claude';

const inSeconds = (seconds: number) =>
  new Date(Date.now() + seconds * 1000).toISOString();

// ------------------------------------------------------------
// What Claude asks for
// ------------------------------------------------------------

/** An app on the person's own computer, such as Claude Code (RFC 8252). */
export function isLocalCallback(uri: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?\/callback$/.test(
    uri
  );
}

/** The only places a code is ever sent to. */
export function isAllowedCallback(uri: string): boolean {
  return uri === CLAUDE_CALLBACK || isLocalCallback(uri);
}

/** Our registered id, or the address of the description Anthropic hosts for its apps. */
function isKnownClient(id: string): boolean {
  return id === REGISTERED_CLIENT_ID || id.startsWith('https://claude.ai/');
}

export interface ConnectRequest {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string | null;
}

/** Null when it isn't a request we can answer; then nobody is sent anywhere. */
export function parseConnectRequest(
  get: (name: string) => string | null | undefined
): ConnectRequest | null {
  const clientId = get('client_id') ?? '';
  const redirectUri = get('redirect_uri') ?? '';
  const challenge = get('code_challenge') ?? '';
  if (
    get('response_type') !== 'code' ||
    get('code_challenge_method') !== 'S256' ||
    !/^[\w-]{43}$/.test(challenge) ||
    !isKnownClient(clientId) ||
    !isAllowedCallback(redirectUri)
  ) {
    return null;
  }
  return { clientId, redirectUri, challenge, state: get('state') ?? null };
}

export function callbackUrl(
  request: ConnectRequest,
  answer: { code: string } | { error: string }
): string {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(answer))
    url.searchParams.set(key, value);
  if (request.state !== null) url.searchParams.set('state', request.state);
  return url.toString();
}

// ------------------------------------------------------------
// Signed values
// ------------------------------------------------------------

type Purpose = 'code' | 'access';

function signature(purpose: Purpose, body: string): Buffer {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) throw new Error('ENCRYPTION_KEY is not set');
  return createHmac('sha256', `mcp-${purpose}:${secret}`).update(body).digest();
}

function seal(purpose: Purpose, payload: object, seconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString(
    'base64url'
  );
  return `wacrm_${purpose}_${body}.${signature(purpose, body).toString('base64url')}`;
}

/** The payload, or null when it is made up, changed or too old. */
function unseal<T>(
  purpose: Purpose,
  token: string
): (T & { exp: number }) | null {
  const prefix = `wacrm_${purpose}_`;
  if (!token.startsWith(prefix)) return null;
  const [body, mac, ...rest] = token.slice(prefix.length).split('.');
  if (!body || !mac || rest.length > 0) return null;
  const given = Buffer.from(mac, 'base64url');
  const right = signature(purpose, body);
  if (given.length !== right.length || !timingSafeEqual(given, right))
    return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  return payload.exp > Date.now() / 1000 ? payload : null;
}

// ------------------------------------------------------------
// Connecting
// ------------------------------------------------------------

interface CodePayload {
  jti: string;
  client: string;
  redirect: string;
  challenge: string;
}

/**
 * The person said yes. The caller has checked that they run this install.
 * `db` is their own session, so the database checks that they are an admin
 * with a finished login, and logs who did it.
 */
export async function startConnection(
  db: SupabaseClient,
  owner: { accountId: string; userId: string },
  request: ConnectRequest
): Promise<string> {
  const payload: CodePayload = {
    jti: randomUUID(),
    client: request.clientId,
    redirect: request.redirectUri,
    challenge: request.challenge,
  };
  const code = seal('code', payload, CODE_SECONDS);
  const { error } = await db.from('api_keys').insert({
    account_id: owner.accountId,
    created_by: owner.userId,
    name: isLocalCallback(request.redirectUri) ? 'Claude Code' : 'Claude',
    key_prefix: 'claude',
    key_hash: hashApiKey(code),
    scopes: [MCP_SCOPE],
    expires_at: inSeconds(CODE_SECONDS),
  });
  if (error) throw new Error(`could not save the connection: ${error.message}`);
  return code;
}

export interface Tokens {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

const invalidGrant = () =>
  new OAuthError(
    OAuthErrorCode.InvalidGrant,
    'This connection has ended. Connect again.'
  );

/** Trade the current credential for new ones. Works once per credential. */
async function swap(current: string): Promise<Tokens> {
  const refresh = `wacrm_refresh_${randomBytes(32).toString('base64url')}`;
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin()
    .from('api_keys')
    .update({
      key_hash: hashApiKey(refresh),
      expires_at: inSeconds(IDLE_DAYS * 24 * 60 * 60),
      last_used_at: now,
    })
    .eq('key_hash', hashApiKey(current))
    .contains('scopes', [MCP_SCOPE])
    .is('revoked_at', null)
    .gt('expires_at', now)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(`could not swap the token: ${error.message}`);
  if (!data) throw invalidGrant();
  return {
    access_token: seal('access', { id: data.id }, ACCESS_SECONDS),
    token_type: 'Bearer',
    expires_in: ACCESS_SECONDS,
    refresh_token: refresh,
    scope: MCP_SCOPE,
  };
}

export async function redeemCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  verifier: string;
}): Promise<Tokens> {
  const payload = unseal<CodePayload>('code', input.code);
  const challenge = createHash('sha256')
    .update(input.verifier)
    .digest('base64url');
  if (
    !payload ||
    payload.client !== input.clientId ||
    payload.redirect !== input.redirectUri ||
    payload.challenge !== challenge
  ) {
    throw invalidGrant();
  }
  return swap(input.code);
}

export async function refreshConnection(refreshToken: string): Promise<Tokens> {
  if (!refreshToken.startsWith('wacrm_refresh_')) throw invalidGrant();
  return swap(refreshToken);
}

// ------------------------------------------------------------
// Every request
// ------------------------------------------------------------

const invalidToken = () =>
  new OAuthError(OAuthErrorCode.InvalidToken, 'Connect to the CRM again');

/** Who an access token speaks for. Throws when it no longer may. */
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const payload = unseal<{ id: string }>('access', token);
  if (!payload) throw invalidToken();

  const db = supabaseAdmin();
  const { data: row, error } = await db
    .from('api_keys')
    .select('id, account_id, created_by, scopes, expires_at, revoked_at')
    .eq('id', payload.id)
    .maybeSingle();
  if (error) throw new Error(`could not read the connection: ${error.message}`);
  if (
    !row?.created_by ||
    row.revoked_at ||
    !row.scopes.includes(MCP_SCOPE) ||
    Date.parse(row.expires_at) <= Date.now()
  ) {
    throw invalidToken();
  }

  const [{ data: person, error: personError }, platformAdmin, open] =
    await Promise.all([
      db
        .from('profiles')
        .select('account_id, account_role')
        .eq('user_id', row.created_by)
        .maybeSingle(),
      db
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', row.created_by)
        .maybeSingle(),
      isWorkspaceOpen(db, row.account_id),
    ]);
  if (personError)
    throw new Error(`could not read the person: ${personError.message}`);
  if (platformAdmin.error) {
    throw new Error(
      `could not read the person: ${platformAdmin.error.message}`
    );
  }
  if (
    !open ||
    !platformAdmin.data ||
    !person ||
    person.account_id !== row.account_id ||
    !isAccountRole(person.account_role) ||
    !hasMinRole(person.account_role, 'admin')
  ) {
    throw invalidToken();
  }

  return {
    token,
    clientId: row.id,
    scopes: row.scopes,
    expiresAt: payload.exp,
    extra: { accountId: row.account_id },
  };
}
