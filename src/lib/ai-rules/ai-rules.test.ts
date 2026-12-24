import { describe, expect, it } from 'vitest'
import { draftFrom, readJson, readingFrom } from './ask'
import { alertRecipient, waitedLongEnough } from './no-reply'
import { personId, type Team } from './team'
import { DEFAULT_SETTINGS, type AlertSettings } from './types'
import { parseActions, parseDraft, parseSettings } from './validate'
import { workingMinutes } from './working-hours'

const targets = { memberIds: new Set(['sara', 'omar']), tagIds: new Set(['urgent']) }

describe('parseActions', () => {
  it('keeps valid actions once', () => {
    expect(
      parseActions(
        [
          { type: 'assign', to: 'manager', extra: 1 },
          { type: 'notify', to: 'sara' },
          { type: 'notify', to: 'sara' },
          { type: 'tag', tag_id: 'urgent' },
          { type: 'pause_ai' },
        ],
        targets,
      ),
    ).toEqual([
      { type: 'assign', to: 'manager' },
      { type: 'notify', to: 'sara' },
      { type: 'tag', tag_id: 'urgent' },
      { type: 'pause_ai' },
    ])
  })

  it.each([
    [[]],
    ['assign'],
    [[{ type: 'assign', to: 'someone-elsewhere' }]],
    [[{ type: 'tag', tag_id: 'other-workspace' }]],
    [[{ type: 'refund' }]],
    [[{ type: 'assign', to: 'sara' }, { type: 'assign', to: 'omar' }]],
  ])('refuses %j', (raw) => {
    expect(parseActions(raw, targets)).toBeNull()
  })

  it('needs a name and a condition', () => {
    const actions = [{ type: 'pause_ai' }]
    expect(parseDraft({ name: ' A ', when_text: ' b ', actions }, targets)).toEqual({
      name: 'A',
      when_text: 'b',
      actions,
    })
    expect(parseDraft({ name: ' ', when_text: 'b', actions }, targets)).toBeNull()
    expect(parseDraft({ name: 'A', when_text: 'b'.repeat(501), actions }, targets)).toBeNull()
  })
})

describe('parseSettings', () => {
  const ids = targets.memberIds
  it('accepts the defaults and a manager from the team', () => {
    expect(parseSettings(DEFAULT_SETTINGS, ids)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ ...DEFAULT_SETTINGS, manager_id: 'sara' }, ids)?.manager_id).toBe('sara')
    expect(
      parseSettings({ ...DEFAULT_SETTINGS, manager_after_minutes: null }, ids)?.manager_after_minutes,
    ).toBeNull()
  })

  it.each([
    [{ manager_id: 'stranger' }],
    [{ no_reply_minutes: 0 }],
    [{ no_reply_minutes: 1.5 }],
    [{ manager_after_minutes: undefined }],
    [{ timezone: 'Mars/Base' }],
    [{ hours_only: true, work_days: [] }],
    [{ work_start: 1440 }],
  ])('refuses %j', (change) => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...change }, ids)).toBeNull()
  })
})

describe('workingMinutes', () => {
  // Qatar is UTC+3. 24 December 2026 is a Thursday, the last working day.
  const at = (iso: string) => new Date(`${iso}+03:00`)
  const count = (from: string, to: string, change: Partial<AlertSettings> = {}) =>
    workingMinutes(at(from), at(to), { ...DEFAULT_SETTINGS, ...change })

  it('counts only open hours', () => {
    expect(count('2026-12-24T10:00:00', '2026-12-24T10:20:00')).toBe(20)
    expect(count('2026-12-24T08:00:00', '2026-12-24T09:05:00')).toBe(5)
    expect(count('2026-12-24T17:50:00', '2026-12-24T23:00:00')).toBe(10)
  })

  it('skips the weekend', () => {
    expect(count('2026-12-24T17:50:00', '2026-12-27T09:05:00')).toBe(15)
    expect(count('2026-12-25T10:00:00', '2026-12-26T23:00:00')).toBe(0)
  })

  it('handles a shift past midnight, which belongs to the day it began', () => {
    const night = { work_start: 18 * 60, work_end: 2 * 60 }
    expect(count('2026-12-24T23:50:00', '2026-12-25T00:10:00', night)).toBe(20)
    expect(count('2026-12-25T01:30:00', '2026-12-25T05:00:00', night)).toBe(30)
    expect(count('2026-12-25T19:00:00', '2026-12-25T20:00:00', night)).toBe(0)
  })

  it('treats the same start and end as open all day', () => {
    expect(
      count('2026-12-23T22:00:00', '2026-12-24T02:00:00', { work_start: 540, work_end: 540 }),
    ).toBe(240)
  })
})

describe('who hears about a waiting customer', () => {
  const team: Team = { ownerId: 'owner', managerId: 'manager', memberIds: new Set(['owner', 'manager', 'sara']) }
  const first = { step: 1 as const, first_user_id: null }

  it('starts with the person on the chat, else the manager', () => {
    expect(alertRecipient({ ...first, assigned_agent_id: 'sara' }, team)).toBe('sara')
    expect(alertRecipient({ ...first, assigned_agent_id: null }, team)).toBe('manager')
    expect(alertRecipient({ ...first, assigned_agent_id: 'left-the-team' }, team)).toBe('manager')
  })

  it('then goes to someone who has not heard yet', () => {
    const second = { step: 2 as const, assigned_agent_id: null }
    expect(alertRecipient({ ...second, first_user_id: 'sara' }, team)).toBe('manager')
    expect(alertRecipient({ ...second, first_user_id: 'manager' }, team)).toBe('owner')
    expect(
      alertRecipient({ ...second, first_user_id: 'owner' }, { ...team, managerId: 'owner' }),
    ).toBeNull()
  })

  it('waits for working hours when asked to', () => {
    const due = { step: 1 as const, waiting_since: '2026-12-24T20:00:00+03:00' }
    const now = new Date('2026-12-27T09:10:00+03:00')
    expect(waitedLongEnough(due, DEFAULT_SETTINGS, now)).toBe(true)
    expect(waitedLongEnough(due, { ...DEFAULT_SETTINGS, hours_only: true }, now)).toBe(false)
    const later = new Date('2026-12-27T09:15:00+03:00')
    expect(waitedLongEnough(due, { ...DEFAULT_SETTINGS, hours_only: true }, later)).toBe(true)
    expect(
      waitedLongEnough({ ...due, step: 2 }, { ...DEFAULT_SETTINGS, hours_only: true }, later),
    ).toBe(false)
  })

  it('does not send a rule to someone who left', () => {
    expect(personId(team, 'sara')).toBe('sara')
    expect(personId(team, 'left')).toBeNull()
  })
})

describe('reading the AI answer', () => {
  it('finds the JSON inside other text', () => {
    expect(readJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(() => readJson('I cannot help')).toThrow()
  })

  it('ignores rules that do not exist and repeats', () => {
    expect(
      readingFrom(
        '{"matches":[{"rule":2,"reason":"angry"},{"rule":2},{"rule":9},{"rule":"x"},null],"summary":"Wants a refund"}',
        2,
      ),
    ).toEqual({ matches: [{ index: 1, reason: 'angry' }], summary: 'Wants a refund' })
    expect(readingFrom('{"matches":"none"}', 2)).toEqual({ matches: [], summary: '' })
  })

  it('turns codes into people and tags, and drops what is unknown', () => {
    const people = { members: [{ id: 'sara', name: 'Sara' }], tags: [{ id: 'urgent', name: 'Urgent' }] }
    const draft = draftFrom(
      JSON.stringify({
        name: 'Late delivery',
        when: 'They complain about a late delivery',
        actions: [
          { type: 'assign', to: 'M1' },
          { type: 'assign', to: 'manager' },
          { type: 'tag', tag: 'T1' },
          { type: 'tag', tag: 'T7' },
          { type: 'refund' },
        ],
        not_possible: ['Give a refund', 3],
      }),
      people,
    )
    expect(draft).toEqual({
      name: 'Late delivery',
      when_text: 'They complain about a late delivery',
      actions: [{ type: 'assign', to: 'sara' }, { type: 'tag', tag_id: 'urgent' }],
      not_possible: ['Give a refund'],
    })
  })
})
