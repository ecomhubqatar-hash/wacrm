// DELETE /api/login/two-factor — turn off the caller's authenticator app.
// Goes through the service role because Supabase only lets a session that
// used the app remove it, and someone who lost their phone got in with a
// backup code instead.

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requireFinishedLogin } from '@/lib/auth/login-codes';
import { removeTwoFactor } from '@/lib/auth/two-factor';

export async function DELETE() {
  try {
    const { userId } = await requireFinishedLogin();
    await removeTwoFactor(userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
