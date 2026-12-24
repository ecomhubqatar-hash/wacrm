import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  AI_PACK_COLUMNS,
  type AgentTopup,
  type AiPack,
} from '@/lib/platform/plan';

/** What the public page may show. Never pass the whole settings row on. */
export interface PublicPrices {
  currency: string;
  /** The main plan for a year, or null while it isn't set. */
  yearly: number | null;
  /** The main plan for one month, when paid monthly. Null until it is set. */
  monthly: number | null;
  /** One more WhatsApp number for a year. */
  extraNumber: number | null;
  /** AI agent credits a month in the plan. */
  agentCredits: number | null;
  agentTopups: AgentTopup[];
  /** AI Supervision credits given once, to try it. */
  supervisionCredits: number | null;
  packs: AiPack[];
  /** Free days for a new client. 0 when there are none. */
  trialDays: number;
}

/** Same default as the database. */
const TRIAL_DAYS = 3;

const NO_PRICES: PublicPrices = {
  currency: 'QAR',
  yearly: null,
  monthly: null,
  extraNumber: null,
  agentCredits: null,
  agentTopups: [],
  supervisionCredits: null,
  packs: [],
  trialDays: TRIAL_DAYS,
};

const price = (value: unknown): number | null => {
  const n = value === null || value === undefined ? NaN : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function toPublicPrices(
  settings: Record<string, unknown>,
  packs: AiPack[]
): PublicPrices {
  return {
    currency: typeof settings.currency === 'string' ? settings.currency : 'QAR',
    yearly: price(settings.yearly_price),
    monthly: price(settings.monthly_price),
    extraNumber: price(settings.extra_number_price),
    agentCredits: price(settings.ai_included_credits),
    agentTopups: Array.isArray(settings.agent_topups)
      ? (settings.agent_topups as AgentTopup[])
      : [],
    supervisionCredits: price(settings.ai_trial_credits),
    trialDays:
      typeof settings.trial_days === 'number'
        ? settings.trial_days
        : TRIAL_DAYS,
    packs: packs.map((p) => ({
      id: p.id,
      name: p.name,
      monthly_credits: Number(p.monthly_credits),
      yearly_price: Number(p.yearly_price),
    })),
  };
}

/**
 * The prices saved on the Clients page. If they can't be read, the page
 * still works and asks people to message us for the price.
 */
export async function loadPublicPrices(): Promise<PublicPrices> {
  try {
    const db = supabaseAdmin();
    const [settings, packs] = await Promise.all([
      // '*' because monthly_price and trial_days come with migration 075,
      // and naming a missing column fails the whole request.
      db.from('platform_settings').select('*').maybeSingle(),
      db
        .from('ai_packs')
        .select(AI_PACK_COLUMNS)
        .order('yearly_price', { ascending: true }),
    ]);
    if (settings.error || !settings.data) {
      console.error('[welcome] prices failed:', settings.error);
      return NO_PRICES;
    }
    return toPublicPrices(settings.data, (packs.data ?? []) as AiPack[]);
  } catch (error) {
    console.error('[welcome] prices failed:', error);
    return NO_PRICES;
  }
}
