import { supabaseAdmin } from '@/lib/flows/admin-client';

/** Removes every authenticator app from a user's login. Server-only. */
export async function removeTwoFactor(userId: string): Promise<void> {
  const mfa = supabaseAdmin().auth.admin.mfa;
  const { data, error } = await mfa.listFactors({ userId });
  if (error) throw new Error(error.message);
  for (const factor of data.factors) {
    const { error: failed } = await mfa.deleteFactor({ userId, id: factor.id });
    if (failed) throw new Error(failed.message);
  }
}
