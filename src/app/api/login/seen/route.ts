// POST /api/login/seen — the app calls this once per login, which covers
// logins that never typed a code. See noteLogin().

import { NextResponse } from 'next/server';

import { noteLogin } from '@/lib/auth/login-devices';

export async function POST(request: Request) {
  await noteLogin(request);
  return NextResponse.json({ ok: true });
}
