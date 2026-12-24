import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getPlatformAdminId } from '@/lib/platform/admin'

/** Tells the sidebar whether to show the Clients page. */
export async function GET() {
  try {
    return NextResponse.json({ is_platform_admin: (await getPlatformAdminId()) !== null })
  } catch (error) {
    return toErrorResponse(error)
  }
}
