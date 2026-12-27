// ============================================================
// /api/mcp: the address people add in Claude to ask about their CRM.
//
// Read only, and only for the owner of this install, who said yes on /connect-claude.
// Set-up and safety notes: docs/mcp.md.
// ============================================================

import {
  createMcpHandler,
  requireBearerAuth,
} from '@modelcontextprotocol/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { resourceMetadataUrl } from '@/lib/mcp/discovery';
import { verifyAccessToken } from '@/lib/mcp/oauth';
import { MCP_SCOPE } from '@/lib/mcp/scope';
import { createCrmServer } from '@/lib/mcp/server';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const mcp = createMcpHandler(({ authInfo }) =>
  createCrmServer(supabaseAdmin(), authInfo!.extra!.accountId as string)
);

async function handler(request: Request): Promise<Response> {
  const auth = await requireBearerAuth({
    verifier: { verifyAccessToken },
    requiredScopes: [MCP_SCOPE],
    resourceMetadataUrl: resourceMetadataUrl(request),
  })(request);
  if (auth instanceof Response) return auth;

  const limit = checkRateLimit(`mcp:${auth.clientId}`, RATE_LIMITS.publicApi);
  if (!limit.success) return rateLimitResponse(limit);

  return mcp.fetch(request, { authInfo: auth });
}

export { handler as GET, handler as POST, handler as DELETE };
