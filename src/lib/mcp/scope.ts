/**
 * What a connection to Claude may do: read. Not in API_SCOPES, so an API
 * key can't be given it, and rows that have it are connections, not keys.
 */
export const MCP_SCOPE = 'mcp:read';

/** Where Claude sends its questions. Added to the CRM's own address. */
export const MCP_PATH = '/api/mcp';
