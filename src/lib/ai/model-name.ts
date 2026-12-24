/** "claude-haiku-5-5" as "Claude Haiku 5.5". Other models keep their id. */
export function modelName(model: string): string {
  const match = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(model)
  if (!match) return model
  const [, family, major, minor] = match
  const name = family[0].toUpperCase() + family.slice(1)
  return `Claude ${name} ${minor ? `${major}.${minor}` : major}`
}
