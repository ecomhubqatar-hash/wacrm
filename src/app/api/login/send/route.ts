// POST /api/login/send — email the signed-in session its login code.
// Body: { again?: boolean }. Reachable before the login is finished.

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import {
  currentLogin,
  isLoginAdmin,
  maskEmail,
  requireFinishedLogin,
  sendLoginCode,
} from '@/lib/auth/login-codes';
import { getT } from '@/lib/i18n/translate';

const t = getT('LoginCodes.api');

export async function POST(request: Request) {
  try {
    const login = await currentLogin();
    const body = await request.json().catch(() => null);
    const result = await sendLoginCode(login, body?.again === true);

    switch (result.status) {
      case 'sent':
        return NextResponse.json({ sent_to: maskEmail(login.email) });
      case 'wait':
        return NextResponse.json({ error: t('wait', { seconds: result.seconds }) }, { status: 429 });
      case 'limit':
        return NextResponse.json({ error: t('limit') }, { status: 429 });
      case 'failed': {
        // The mail server's own words help whoever is setting it up, and
        // nobody else should see them.
        const showReason =
          (await isLoginAdmin(login.userId)) &&
          (await requireFinishedLogin().then(() => true, () => false));
        return NextResponse.json(
          { error: t('emailFailed'), ...(showReason && { reason: result.reason }) },
          { status: 502 },
        );
      }
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
