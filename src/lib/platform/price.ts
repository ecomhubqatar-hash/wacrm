/** undefined = not a valid price; null = no price set. */
export function parsePrice(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9
    ? Math.round(value * 100) / 100
    : undefined
}
