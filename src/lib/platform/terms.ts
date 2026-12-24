/**
 * The version of /terms clients accept, also shown there as its date.
 * Change it whenever the text changes in a way clients must agree to:
 * everyone who runs a client workspace is then asked again.
 */
export const TERMS_VERSION = '2026-12-24'

/** Shows a draft notice on /terms. Turn off once a lawyer has checked the text and the blanks are filled in. */
export const TERMS_DRAFT = true

export interface TermsStatus {
  /** False for workspaces from before there were terms. */
  terms_required: boolean
  terms_version: string | null
}

/**
 * Whether to ask before showing the CRM. Until the first acceptance the
 * database keeps the workspace closed for everyone in it. A newer version
 * is only asked of people who can accept it, so a team keeps working.
 */
export function needsTerms(status: TermsStatus | null | undefined, canAccept: boolean): boolean {
  if (!status?.terms_required) return false
  return !status.terms_version || (canAccept && status.terms_version !== TERMS_VERSION)
}
