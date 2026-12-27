import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  callbackUrl,
  parseConnectRequest,
  startConnection,
} from '@/lib/mcp/oauth';
import { requirePlatformAdmin } from '@/lib/platform/admin';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

/**
 * The "Allow" button on /connect-claude. Answers with the address to go
 * back to. JSON only, which another website can't send with the person's
 * cookies.
 */
export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return NextResponse.json({ error: 'JSON only' }, { status: 415 });
    }
    await requirePlatformAdmin();
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `admin:mcpConnect:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const params = new URLSearchParams(
      typeof body?.query === 'string' ? body.query : ''
    );
    const asked = parseConnectRequest((name) => params.get(name));
    if (!asked)
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

    const code = await startConnection(ctx.supabase, ctx, asked);
    return NextResponse.json({ url: callbackUrl(asked, { code }) });
  } catch (err) {
    return toErrorResponse(err);
  }
}
