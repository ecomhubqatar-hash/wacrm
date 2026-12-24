// GET /api/login/security — what Settings → Login & security shows.

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { isLoginAdmin, requireFinishedLogin, smtpConfig } from '@/lib/auth/login-codes';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export interface LoginSecurity {
  email_codes_on: boolean;
  two_factor_on: boolean;
  backup_codes_left: number;
  /** Only for whoever may change the login rules for everyone. */
  admin: null | {
    email_ready: boolean;
    skips: { user_id: string; email: string }[];
  };
}

export async function GET() {
  try {
    const login = await requireFinishedLogin();
    const admin = supabaseAdmin();
    const [settings, backup, factors, isAdmin] = await Promise.all([
      admin.from('login_settings').select('email_codes_on').single(),
      admin
        .from('login_backup_codes')
        .select('code_hash', { count: 'exact', head: true })
        .eq('user_id', login.userId)
        .is('used_at', null),
      admin.auth.admin.mfa.listFactors({ userId: login.userId }),
      isLoginAdmin(login.userId),
    ]);
    const failed = settings.error ?? backup.error ?? factors.error;
    if (failed) throw new Error(failed.message);

    const body: LoginSecurity = {
      email_codes_on: settings.data!.email_codes_on,
      two_factor_on: factors.data!.factors.some((f) => f.status === 'verified'),
      backup_codes_left: backup.count ?? 0,
      admin: isAdmin ? { email_ready: smtpConfig() !== null, skips: await listSkips() } : null,
    };
    return NextResponse.json(body);
  } catch (err) {
    return toErrorResponse(err);
  }
}

async function listSkips() {
  const admin = supabaseAdmin();
  const { data, error } = await admin.from('login_code_skips').select('user_id').order('created_at');
  if (error) throw new Error(error.message);
  return Promise.all(
    data.map(async ({ user_id }) => {
      const { data: found } = await admin.auth.admin.getUserById(user_id);
      return { user_id: user_id as string, email: found.user?.email ?? user_id };
    }),
  );
}
