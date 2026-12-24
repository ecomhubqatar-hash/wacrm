# Login codes and two-factor

After the password, a login can ask for:

- **a code by email**, for everyone, on every login. Off until the person
  who runs the install turns it on in **Settings → Login & security**.
- **a code from an authenticator app**, for each person who sets it up in
  the same place.

A **backup code** replaces both, once.

## Turning on email codes

1. Run `supabase/migrations/069_login_codes.sql`.
2. Set `SMTP_USER` and `SMTP_PASS` (see `.env.local.example`) and redeploy.
   On Vercel, tick **Production** for both; a saved variable only reaches
   deployments made after it.
3. In Settings → Login & security, add anyone who must log in without a
   code, then send yourself a test code and type it in. Codes only turn on
   once that code has arrived.

People who are already logged in are not interrupted.

These settings are separate from Supabase's own email (sign-up and password
reset links), which is configured in the Supabase dashboard and can use the
same mailbox.

## How it is enforced

Supabase issues a session as soon as the password is right, so the browser
could talk to the database before the second step. Migration 069 therefore
checks in the database: a pre-request hook (`check_login`) covers every
Data API request, and restrictive `login_complete` policies cover Realtime
and Storage. The middleware sends unfinished logins to `/verify` and refuses
them on API routes.

A new table added to the `supabase_realtime` publication needs its own
`login_complete` policy; the Migrations CI job fails without one.

## If nobody can log in

Run this in the Supabase SQL editor. It takes effect at once:

```sql
UPDATE login_settings SET email_codes_on = FALSE;
```

For one person who lost their phone and their backup codes, use **Turn off
their two-factor** in Settings → Login & security, or delete their factor:

```sql
DELETE FROM auth.mfa_factors
WHERE user_id = (SELECT id FROM auth.users WHERE email = 'person@example.com');
```
