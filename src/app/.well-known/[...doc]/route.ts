import { oauthMetadataResponse } from '@modelcontextprotocol/server';

import { discovery } from '@/lib/mcp/discovery';

/** Tells Claude how to sign in to /api/mcp (RFC 9728 and RFC 8414). */
function handler(request: Request): Response {
  return (
    oauthMetadataResponse(request, discovery(request)) ??
    new Response(null, { status: 404 })
  );
}

export { handler as GET, handler as OPTIONS };
