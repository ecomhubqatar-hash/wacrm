import { expect, it } from 'vitest'

import { modelName } from './model-name'

it.each([
  ['claude-haiku-5-5', 'Claude Haiku 5.5'],
  ['claude-sonnet-5', 'Claude Sonnet 5'],
  ['claude-opus-4-20250514', 'Claude Opus 4'],
  ['gpt-4o-mini', 'gpt-4o-mini'],
])('%s is shown as %s', (id, name) => {
  expect(modelName(id)).toBe(name)
})
