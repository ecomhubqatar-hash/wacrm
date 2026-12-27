import { NextResponse } from 'next/server';

import { isAllowedCallback, REGISTERED_CLIENT_ID } from '@/lib/mcp/oauth';

/**
 * Claude introduces itself (RFC 7591). Nothing is stored: every client gets
 * the same id, and only the callbacks we know are accepted.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const uris: unknown = body?.redirect_uris;
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    !uris.every((uri) => typeof uri === 'string' && isAllowedCallback(uri))
  ) {
    return NextResponse.json(
      {
        error: 'invalid_redirect_uri',
        error_description: 'Only Claude can connect to this CRM',
      },
      { status: 400 }
    );
  }
  return NextResponse.json(
    {
      client_id: REGISTERED_CLIENT_ID,
      client_name: 'Claude',
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201 }
  );
}
