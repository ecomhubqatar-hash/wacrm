# Security checks

Run these before a big release and after every move to another server.
Nothing here touches the live site except the last section, which only
looks at it from outside.

## 1. Can one client reach another client's data?

Needs Docker and `psql`. Uses a throwaway local Supabase with made-up
clients, never the live project (the script refuses any other address).

```bash
npx supabase start            # applies every migration
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  -v ON_ERROR_STOP=1 -f supabase/ci/verify-schema.sql
node scripts/check-client-separation.mjs
npx supabase stop --no-backup
```

The script signs up two clients, fills every table for both, and then
tries to read, change, delete and add rows and files across them, as the
other client and as a signed-out visitor. It must end with
`0 got through`. A new table is picked up by itself; if the script can't
fill it, it says so, and needs a sample row.

## 2. The code

```bash
npm audit --omit=dev          # known holes in the software used: must be 0
npm run typecheck && npm run lint && npm test && npm run build
```

Then look at what changed since the last check:

- Every new `src/app/api/**/route.ts` checks who is calling, and filters
  on `account_id` itself when it uses the service role.
- Every new table has row level security, `account_id` policies and
  `workspace_open`. A table that points at another table is listed in
  `enforce_same_workspace` (migration 073).
- Every request to an address a client typed in goes through
  `isDeliverableUrl` and `publicOnly` (`src/lib/webhooks/ssrf.ts`).
- No keys in the repository. It is public.

## 3. The server (Contabo or any other VPS)

Vercel takes care of all of this. On a server of our own, we do.

- [ ] Log in with an SSH key only: `PermitRootLogin no`,
      `PasswordAuthentication no`. Check with `sshd -T`.
- [ ] Firewall: only 22, 80 and 443 open. Docker opens published ports
      past `ufw`, so publish the app on `127.0.0.1` only
      (`127.0.0.1:3000:3000` in `docker-compose.yml`).
- [ ] Automatic security updates (`unattended-upgrades`) and `fail2ban`.
- [ ] nginx in front with HTTPS, a certificate that renews itself, and
      HTTP redirected to HTTPS.
- [ ] nginx sets the visitor's address itself. The limits on login codes
      and invitations count per `X-Real-IP`, and would trust a made-up
      one: `proxy_set_header X-Real-IP $remote_addr;` and
      `proxy_set_header X-Forwarded-For $remote_addr;`. It also clears
      the headers only Vercel or Cloudflare should set:
      `proxy_set_header X-Vercel-IP-Country "";` and
      `proxy_set_header CF-IPCountry "";`.
- [ ] One app process. The limits are kept in memory, so two would each
      count separately.
- [ ] `.env.local` belongs to the deploy user, `chmod 600`, and is in no
      backup that others can read.
- [ ] The app runs as a normal user (the `Dockerfile` does this).
- [ ] New keys for the new server: anything that was stored on the old
      host is replaced, then deleted there. **Not `ENCRYPTION_KEY`**:
      saved WhatsApp and Page tokens can't be read without it, so move
      it over as it is.
- [ ] Contabo panel, GitHub, Supabase, Meta, the domain and the mailbox
      all have two-step login.
- [ ] Supabase: Site URL and redirect URLs name the new address and the
      old one is removed. `bot-timer.sql` and `alert-timer.sql` are run
      again with the new address.
- [ ] A backup has been restored once, to know that it works.

## 4. From outside, once the new address works

```bash
nmap -Pn -p- SERVER_IP                 # only 22, 80, 443
curl -sI https://APP | grep -iE 'strict-transport|content-security|x-frame|x-content-type'
curl -s -o /dev/null -w '%{http_code}\n' https://APP/.env.local     # not 200
curl -s -o /dev/null -w '%{http_code}\n' https://APP/api/platform/clients   # 401
curl -s -o /dev/null -w '%{http_code}\n' https://APP/api/flows/cron         # 401
```

Only ever scan our own server. Then log in once from a private window: it
must ask for the emailed code, send a new-device email, and show up under
Settings, Activity log.
