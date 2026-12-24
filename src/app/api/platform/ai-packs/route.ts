import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import { AI_PACK_COLUMNS, type AiPack } from '@/lib/platform/plan'
import { parsePrice } from '@/lib/platform/price'

const t = getT('Api')

const MAX_PACKS = 20

function isCredits(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 10_000_000
}

function listPacks() {
  return supabaseAdmin()
    .from('ai_packs')
    .select(AI_PACK_COLUMNS)
    .order('yearly_price', { ascending: true })
}

/** GET: the AI packs on sale. */
export async function GET() {
  try {
    await requirePlatformAdmin()
    const { data, error } = await listPacks()
    if (error) {
      console.error('[platform/ai-packs] load failed:', error)
      return NextResponse.json({ error: t('platform.loadFailed') }, { status: 500 })
    }
    return NextResponse.json({ packs: data })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * PUT { packs: { id?, name, monthly_credits, yearly_price }[],
 *       topup_credits, topup_price }
 *
 * Replaces the list: packs left out are deleted, which is refused while a
 * client has one.
 */
export async function PUT(request: Request) {
  try {
    await requirePlatformAdmin()
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const invalid = () =>
      NextResponse.json({ error: t('platform.invalidPacks') }, { status: 400 })

    if (!Array.isArray(body.packs) || body.packs.length > MAX_PACKS) return invalid()
    const kept: AiPack[] = []
    const added: Omit<AiPack, 'id'>[] = []
    for (const raw of body.packs as Record<string, unknown>[]) {
      const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
      const price = parsePrice(raw?.yearly_price)
      if (!name || name.length > 60 || !isCredits(raw.monthly_credits) || price == null) {
        return invalid()
      }
      const pack = { name, monthly_credits: raw.monthly_credits, yearly_price: price }
      if (typeof raw.id === 'string') kept.push({ id: raw.id, ...pack })
      else added.push(pack)
    }
    const topupPrice = parsePrice(body.topup_price)
    const topupCredits = body.topup_credits
    if (
      topupPrice === undefined ||
      (topupCredits !== null && !isCredits(topupCredits)) ||
      (topupCredits === null) !== (topupPrice === null)
    ) {
      return invalid()
    }

    const db = supabaseAdmin()
    const failed = (error: { code?: string }) => {
      if (error.code === '22P02') return invalid()
      console.error('[platform/ai-packs] save failed:', error)
      return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
    }

    // Deleting goes first: it is the step that can be refused.
    const { data: current, error: listError } = await listPacks()
    if (listError) return failed(listError)
    const gone = (current as AiPack[])
      .map((p) => p.id)
      .filter((id) => !kept.some((p) => p.id === id))
    if (gone.length > 0) {
      const { error } = await db.from('ai_packs').delete().in('id', gone)
      if (error?.code === '23503') {
        return NextResponse.json({ error: t('platform.packInUse') }, { status: 409 })
      }
      if (error) return failed(error)
    }
    if (kept.length > 0) {
      const { error } = await db.from('ai_packs').upsert(kept)
      if (error) return failed(error)
    }
    if (added.length > 0) {
      const { error } = await db.from('ai_packs').insert(added)
      if (error) return failed(error)
    }
    const topup = { ai_topup_credits: topupCredits, ai_topup_price: topupPrice }
    const { error: topupError } = await db
      .from('platform_settings')
      .upsert({ id: true, ...topup, updated_at: new Date().toISOString() })
    if (topupError) return failed(topupError)

    const { data, error } = await listPacks()
    if (error) return failed(error)
    return NextResponse.json({ packs: data, ...topup })
  } catch (error) {
    return toErrorResponse(error)
  }
}
