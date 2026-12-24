// POST /api/login/backup-codes — replace the caller's backup codes. The
// response is the only time the new ones are ever readable.

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { hashCode, newBackupCodes, requireFinishedLogin } from '@/lib/auth/login-codes';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function POST() {
  try {
    const { userId } = await requireFinishedLogin();
    const codes = newBackupCodes();
    const { error } = await supabaseAdmin().rpc('replace_backup_codes', {
      p_user: userId,
      p_hashes: codes.map((code) => hashCode(userId, code)),
    });
    if (error) throw new Error(`replace_backup_codes: ${error.message}`);
    return NextResponse.json({ codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`) });
  } catch (err) {
    return toErrorResponse(err);
  }
}
