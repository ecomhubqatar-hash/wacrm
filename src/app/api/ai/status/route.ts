import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { loadPlatformAi } from '@/lib/ai/platform-key'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { loadAiAccess, type CreditBalance } from '@/lib/platform/plan'

export interface AiStatusInfo {
  /** not_ready: switched on, but there is no AI key to run on. */
  agent: 'answering' | 'suggesting' | 'off' | 'not_ready'
  supervision: 'watching' | 'no_rules' | 'locked' | 'not_ready'
  /** Rules that suggest or act. */
  rules_on: number
  no_reply_on: boolean
  /** The model each one runs on, also while it is off. Null while no AI is connected. */
  agent_model: string | null
  supervision_model: string | null
}

/** GET: what the AI agent and AI Supervision are doing now. Any member. */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const admin = supabaseAdmin()
    const modelFor = async (balance: CreditBalance): Promise<string | null> => {
      const { managed } = await loadAiAccess(admin, accountId, balance)
      const ai = managed
        ? await loadPlatformAi()
        : await loadAiConfig(admin, accountId, { requireActive: false })
      return ai?.model ?? null
    }
    // A key that can't be read counts as not set up.
    const [agent, watcher, agentModel, supervisionModel, pack, rules, alerts, row] = await Promise.all([
      loadAiConfig(admin, accountId).catch(() => null),
      loadAiConfig(admin, accountId, { use: 'rules' }).catch(() => null),
      modelFor('agent').catch(() => null),
      modelFor('pack').catch(() => null),
      loadAiAccess(admin, accountId, 'pack'),
      supabase
        .from('ai_rules')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .neq('status', 'paused'),
      supabase.from('alert_settings').select('no_reply_on').eq('account_id', accountId).maybeSingle(),
      supabase.from('ai_configs').select('is_active').eq('account_id', accountId).maybeSingle(),
    ])
    const error = rules.error ?? alerts.error ?? row.error
    if (error) throw error

    const rulesOn = rules.count ?? 0
    const info: AiStatusInfo = {
      agent: agentState(row.data?.is_active === true, agent),
      supervision: supervisionState(pack.unlocked, watcher !== null, rulesOn),
      rules_on: rulesOn,
      no_reply_on: pack.unlocked && alerts.data?.no_reply_on === true,
      agent_model: agentModel,
      supervision_model: supervisionModel,
    }
    return NextResponse.json(info)
  } catch (err) {
    return toErrorResponse(err)
  }
}

function agentState(
  switchedOn: boolean,
  config: { autoReplyEnabled: boolean } | null,
): AiStatusInfo['agent'] {
  if (!switchedOn) return 'off'
  if (!config) return 'not_ready'
  return config.autoReplyEnabled ? 'answering' : 'suggesting'
}

function supervisionState(
  unlocked: boolean,
  hasAi: boolean,
  rulesOn: number,
): AiStatusInfo['supervision'] {
  if (!unlocked) return 'locked'
  if (rulesOn === 0) return 'no_rules'
  return hasAi ? 'watching' : 'not_ready'
}
