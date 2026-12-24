import { CREDITS_PER_USE, type CreditBalance } from '@/lib/platform/plan'
import { supabaseAdmin } from './admin-client'
import { generateReply } from './generate'

/**
 * Take AI credits before calling a provider. False means the client has
 * none left: don't make the call. The AI agent and the AI pack (rules)
 * have separate balances.
 *
 * Always true for workspaces on their own AI key. If the claim itself
 * fails the answer is no, because the platform owner pays for the call.
 */
export async function claimAiCredits(
  accountId: string,
  managed: boolean | undefined,
  balance: CreditBalance,
  credits = CREDITS_PER_USE[balance],
): Promise<boolean> {
  if (!managed) return true
  try {
    const { data, error } = await supabaseAdmin().rpc('use_ai_credits', {
      p_account_id: accountId,
      p_credits: credits,
      p_balance: balance,
    })
    if (error) console.error('[ai credits] claim failed:', error)
    return data === true
  } catch (err) {
    console.error('[ai credits] claim threw:', err)
    return false
  }
}

/** Undo part of a claim: the AI failed, or its reply isn't used. */
export async function giveBackAiCredits(
  accountId: string,
  managed: boolean | undefined,
  balance: CreditBalance,
  credits = CREDITS_PER_USE[balance],
): Promise<void> {
  if (!managed) return
  try {
    const { error } = await supabaseAdmin().rpc('give_back_ai_credits', {
      p_account_id: accountId,
      p_credits: credits,
      p_balance: balance,
    })
    if (error) console.error('[ai credits] giving back failed:', error)
  } catch (err) {
    console.error('[ai credits] giving back threw:', err)
  }
}

/**
 * `generateReply` for an answer that `claimAiCredits` was called for.
 * Gives back both credits if the call fails, and the reply's credit if the
 * AI read the message but wrote no answer.
 */
export async function generateClaimedReply(
  accountId: string,
  args: Parameters<typeof generateReply>[0],
): ReturnType<typeof generateReply> {
  const { managed } = args.config
  try {
    const result = await generateReply(args)
    if (result.handoff || !result.text?.trim()) await giveBackAiCredits(accountId, managed, 'agent', 1)
    return result
  } catch (err) {
    await giveBackAiCredits(accountId, managed, 'agent')
    throw err
  }
}
