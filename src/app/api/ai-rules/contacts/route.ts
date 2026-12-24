import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { sendConfirmation } from '@/lib/ai-rules/contacts'
import { bad, CONTACT_COLUMNS } from '@/lib/ai-rules/server'
import { MAX_CONTACTS, MAX_NAME, type AlertContact } from '@/lib/ai-rules/types'
import { requireAi, toErrorResponse } from '@/lib/auth/account'

const EMAIL = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\.]{2,}$/

/** Adds { name, email } to the people alerts can go to, and asks them to confirm. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireAi('admin')
    const body = await request.json().catch(() => null)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!name || name.length > MAX_NAME || email.length > 254 || !EMAIL.test(email)) {
      return bad('invalidContact')
    }

    const db = supabaseAdmin()
    const { count, error: countError } = await db
      .from('alert_contacts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
    if (countError) throw countError
    if ((count ?? 0) >= MAX_CONTACTS) return bad('tooManyContacts', 409)

    // Their own login address is known to be theirs.
    const { data: auth } = await supabase.auth.getUser()
    const own = auth.user?.email?.toLowerCase() === email
    const { data, error } = await db
      .from('alert_contacts')
      .insert({
        account_id: accountId,
        name,
        email,
        status: own ? 'confirmed' : 'pending',
        created_by: userId,
      })
      .select(`${CONTACT_COLUMNS}, token`)
      .single()
    if (error?.code === '23505') return bad('contactExists', 409)
    if (error) throw error

    const { token, ...contact } = data as AlertContact & { token: string }
    if (!own) {
      const result = await sendConfirmation(db, accountId, { ...contact, token })
      if (result !== 'sent') {
        await db.from('alert_contacts').delete().eq('id', contact.id)
        return bad(`confirmation.${result}`, result === 'limit' ? 429 : 502)
      }
    }
    return NextResponse.json({ contact })
  } catch (err) {
    return toErrorResponse(err)
  }
}
