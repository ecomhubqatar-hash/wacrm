import { NextResponse } from 'next/server';
import { OAuthError } from '@modelcontextprotocol/server';

import { requestOrigin } from '@/lib/mcp/discovery';
import { redeemCode, refreshConnection } from '@/lib/mcp/oauth';
import { MCP_PATH } from '@/lib/mcp/scope';

const refuse = (error: string, description: string, status = 400) =>
  NextResponse.json({ error, error_description: description }, { status });

/** Claude swaps its one-time code, and later its refresh token, for new keys. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const get = (name: string) => {
    const value = form?.get(name);
    return typeof value === 'string' ? value : '';
  };

  const resource = get('resource');
  if (resource && resource !== `${requestOrigin(request)}${MCP_PATH}`) {
    return refuse('invalid_target', 'Unknown resource');
  }

  try {
    switch (get('grant_type')) {
      case 'authorization_code':
        return NextResponse.json(
          await redeemCode({
            code: get('code'),
            clientId: get('client_id'),
            redirectUri: get('redirect_uri'),
            verifier: get('code_verifier'),
          })
        );
      case 'refresh_token':
        return NextResponse.json(await refreshConnection(get('refresh_token')));
      default:
        return refuse('unsupported_grant_type', 'Unknown grant type');
    }
  } catch (err) {
    if (err instanceof OAuthError) return refuse(err.code, err.message);
    console.error('[oauth/token]', err);
    return refuse('server_error', 'Try again', 500);
  }
}
