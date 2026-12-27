# MCP server

There are two ways to reach the CRM from an AI assistant:

- **The built-in connector** (`/api/mcp`), for the people who run this
  install. Nothing to install: add the address in Claude and approve it.
- **The `wacrm-mcp` package**, which runs on your own computer with an API
  key. See [below](#the-wacrm-mcp-package).

## The built-in connector

1. In the CRM, open **Settings → Connect to Claude** and copy the address
   (`https://<your CRM>/api/mcp`).
2. In Claude, open **Customize → Connectors → Add custom connector**, paste
   it and press **Add**.
3. Press **Connect**, log in to the CRM and press **Allow**.

It needs no migration and no new environment variable. The CRM must be
reachable from the internet over HTTPS, because Claude's servers call it.

- **Who:** only `platform_admins`, for their own workspace. Clients don't
  see the page and are refused by the server.
- **What:** eight look-ups (summary, customers, chats, messages, deals,
  broadcasts). There is no tool that sends or changes anything.
- **How long:** until it is disconnected in Settings, the person loses
  platform access, or 90 days pass without use. Every request checks this.
- **How:** OAuth 2.1 with PKCE. Codes go only to `claude.ai` or to an app on
  the same computer (Claude Code). A connection is a row in `api_keys` with
  the scope `mcp:read`; see `src/lib/mcp/oauth.ts`.

Changing `ENCRYPTION_KEY` makes Claude renew its access; moving to a new
address means adding the connector again.

## The `wacrm-mcp` package

wacrm ships a [Model Context Protocol](https://modelcontextprotocol.io)
server so you can drive your CRM from AI assistants — Claude Desktop,
Claude Code, Cursor, and any other MCP client — in natural language:

> "How many conversations are still open today?"
> "Show the last five messages with +1 415 555 0123."
> "Send the `order_update` template to that contact."

It lives in [`mcp-server/`](../mcp-server) and is published to npm as
[`wacrm-mcp`](https://www.npmjs.com/package/wacrm-mcp). Under the hood
it's a thin wrapper over the [public API](./public-api.md), so every
request is authenticated and scoped by your instance exactly like any
other API call.

### Quick start

1. Create an API key in the dashboard: **Settings → API keys**. Grant
   only the scopes your assistant needs (a read-only assistant only
   needs the `*:read` scopes).
2. Add the server to your MCP client config:

   ```jsonc
   {
     "mcpServers": {
       "wacrm": {
         "command": "npx",
         "args": ["-y", "wacrm-mcp"],
         "env": {
           "WACRM_BASE_URL": "https://crm.example.com",
           "WACRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx"
         }
       }
     }
   }
   ```

That's **read-only** — the safe default. To let the assistant change
data or send messages, add `"WACRM_ENABLE_WRITES": "true"` (and
`"WACRM_ENABLE_BROADCASTS": "true"` for mass sends) to `env`.

### What it exposes

- **Reads (always on):** `whoami`, contacts (list/get), conversations
  (list/get), messages (list), broadcast status.
- **Writes (opt-in):** send a message, create/update a contact.
- **Broadcasts (opt-in):** launch a template broadcast — requires an
  explicit `confirm` and is marked destructive.

### Safety

Because sending WhatsApp messages is a real side effect, the server is
**read-only until you opt in**, layered on top of the API key's own
scopes. Give an assistant a read-only key and read-only config and it
physically cannot send anything. See the
[server README](../mcp-server/README.md) for the full tool list and
safety model.
