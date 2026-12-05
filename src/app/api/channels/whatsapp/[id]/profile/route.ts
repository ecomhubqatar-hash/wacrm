import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import {
  cleanProfileUpdate,
  getBusinessProfile,
  updateBusinessProfile,
} from '@/lib/channels/meta-channel'
import { loadNumber } from '@/lib/channels/load-number'

const t = getT('Api')

// GET  the number's WhatsApp business profile (what customers see).
// POST update it: { about, description, address, email, websites, vertical }.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('viewer')
    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    try {
      const profile = await getBusinessProfile(number.phoneNumberId, number.accessToken)
      return NextResponse.json({ profile })
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 502 },
      )
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
    const clean = cleanProfileUpdate(body)
    if (!clean.ok) return NextResponse.json({ error: clean.error, field_error: true }, { status: 400 })
    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    try {
      await updateBusinessProfile(number.phoneNumberId, number.accessToken, clean.patch)
      const profile = await getBusinessProfile(number.phoneNumberId, number.accessToken)
      return NextResponse.json({ profile })
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 502 },
      )
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
