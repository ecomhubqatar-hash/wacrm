import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/server';
import type { AuthMetadataOptions } from '@modelcontextprotocol/server';

import { MCP_PATH, MCP_SCOPE } from './scope';

const first = (header: string | null) => header?.split(',')[0]?.trim() || null;

/**
 * The address this request came in on. Claude compares it with the one the
 * person typed, so it can't simply be NEXT_PUBLIC_SITE_URL: the site may
 * answer on two addresses. A made-up Host only changes the caller's own
 * answer, which is never cached.
 */
export function requestOrigin(request: Request): string {
  const host =
    first(request.headers.get('x-forwarded-host')) ??
    request.headers.get('host');
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '');
  const local = !host || /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  // A tunnel or proxy that hides the real address.
  if (local && site) return site;
  if (!host) return new URL(request.url).origin;
  const proto =
    first(request.headers.get('x-forwarded-proto')) ??
    (local ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function resourceMetadataUrl(request: Request): string {
  return getOAuthProtectedResourceMetadataUrl(
    new URL(MCP_PATH, requestOrigin(request))
  );
}

/** The two documents that tell Claude where to send people to sign in. */
export function discovery(request: Request): AuthMetadataOptions {
  const origin = requestOrigin(request);
  return {
    resourceServerUrl: new URL(MCP_PATH, origin),
    resourceName: 'WhatsApp CRM',
    scopesSupported: [MCP_SCOPE],
    oauthMetadata: {
      issuer: origin,
      authorization_endpoint: `${origin}/connect-claude`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      scopes_supported: [MCP_SCOPE],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
    },
  };
}
