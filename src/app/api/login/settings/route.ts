// POST /api/login/settings — the login rules for everyone. Only for the
// person who runs this install.
//
//   { action: 'on', code }                  turn emailed codes on; `code` is one
//                                           that was just emailed to the caller,
//                                           which proves that email works
//   { action: 'off' }
//   { action: 'add-skip', email }           this person logs in without a code
//   { action: 'remove-skip', user_id }
//   { action: 'reset-two-factor', email }   for someone who lost their phone

import { NextResponse } from 'next/server';

import { ForbiddenError, toErrorResponse } from '@/lib/auth/account';
import { checkLoginCode, isLoginAdmin, requireFinishedLogin } from '@/lib/auth/login-codes';
import { removeTwoFactor } from '@/lib/auth/two-factor';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';

const t = getT('LoginCodes.api');

export async function POST(request: Request) {
  try {
    const login = await requireFinishedLogin();
    if (!(await isLoginAdmin(login.userId))) throw new ForbiddenError();
    const body = await request.json().catch(() => null);
    const admin = supabaseAdmin();
    const badRequest = (key: string) => NextResponse.json({ error: t(key) }, { status: 400 });

    switch (body?.action) {
      case 'on': {
        const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : '';
        const result = await checkLoginCode(login, code);
        if (result !== 'ok') return badRequest(result);
        await run(admin.rpc('set_email_codes', { p_on: true, p_by: login.userId }));
        break;
      }
      case 'off':
        await run(admin.rpc('set_email_codes', { p_on: false, p_by: login.userId }));
        break;
      case 'add-skip': {
        const userId = await findUser(body.email);
        if (!userId) return badRequest('noSuchUser');
        await run(admin.from('login_code_skips').upsert({ user_id: userId }));
        break;
      }
      case 'remove-skip':
        if (typeof body.user_id !== 'string') return badRequest('noSuchUser');
        await run(admin.from('login_code_skips').delete().eq('user_id', body.user_id));
        break;
      case 'reset-two-factor': {
        const userId = await findUser(body.email);
        if (!userId) return badRequest('noSuchUser');
        await removeTwoFactor(userId);
        break;
      }
      default:
        return badRequest('badRequest');
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

async function run(query: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await query;
  if (error) throw new Error(error.message);
}

async function findUser(email: unknown): Promise<string | null> {
  if (typeof email !== 'string' || !email.trim()) return null;
  const { data, error } = await supabaseAdmin().rpc('login_user_id', { p_email: email });
  if (error) throw new Error(error.message);
  return data;
}
