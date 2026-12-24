// POST /api/login/verify — finish the login with the emailed code or a
// backup code. Body: { code: string, backup?: boolean }. Reachable before
// the login is finished. (App codes go straight to Supabase Auth.)

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import {
  checkLoginCode,
  currentLogin,
  hashCode,
  normalizeBackupCode,
} from '@/lib/auth/login-codes';
import { noteLogin } from '@/lib/auth/login-devices';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

const t = getT('LoginCodes.api');

export async function POST(request: Request) {
  try {
    const login = await currentLogin();
    const body = await request.json().catch(() => null);
    const code = typeof body?.code === 'string' ? body.code.slice(0, 40) : '';

    if (body?.backup === true) {
      const limit = checkRateLimit(`backup-code:${login.userId}`, RATE_LIMITS.backupCode);
      if (!limit.success) return rateLimitResponse(limit);
      const { data, error } = await supabaseAdmin().rpc('use_backup_code', {
        p_user: login.userId,
        p_session: login.sessionId,
        p_hash: hashCode(login.userId, normalizeBackupCode(code)),
      });
      if (error) throw new Error(`use_backup_code: ${error.message}`);
      if (data === true) await noteLogin(request);
      return data === true
        ? NextResponse.json({ ok: true })
        : NextResponse.json({ error: t('wrongBackup') }, { status: 400 });
    }

    const result = await checkLoginCode(login, code.replace(/\D/g, ''));
    if (result === 'ok') await noteLogin(request);
    return result === 'ok'
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: t(result) }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
