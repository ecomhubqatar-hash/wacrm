import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { uploadResumableMedia } from '@/lib/whatsapp/meta-api'
import { getBusinessProfile, updateBusinessProfile } from '@/lib/channels/meta-channel'
import { loadNumber } from '@/lib/channels/load-number'

const t = getT('Api')
const MAX_BYTES = 5 * 1024 * 1024

// POST multipart { file } — set the number's profile photo (JPG or PNG).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const appId = process.env.META_APP_ID
    if (!appId) return NextResponse.json({ error: 'meta_app_id_missing' }, { status: 503 })

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
    }
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      return NextResponse.json({ error: 'photo_type' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'photo_size' }, { status: 400 })

    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    try {
      const { handle } = await uploadResumableMedia({
        appId,
        accessToken: number.accessToken,
        fileName: file.name || 'profile.jpg',
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })
      await updateBusinessProfile(number.phoneNumberId, number.accessToken, {
        profile_picture_handle: handle,
      })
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
