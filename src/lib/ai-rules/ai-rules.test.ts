import { describe, expect, it } from 'vitest'
import { draftFrom, readJson, readingFrom } from './ask'
import { isContactUsed } from './contacts'
import { stepRecipient, waitedLongEnough } from './no-reply'
import { personId, recipientFor, type Team, type TeamContact } from './team'
import { DEFAULT_SETTINGS, type AlertPlan, type AlertSettings } from './types'
import { currentPlans, parseActions, parseDraft, parseSettings } from './validate'
import { workingMinutes } from './working-hours'

const targets = {
  memberIds: new Set(['sara', 'omar']),
  tagIds: new Set(['urgent']),
  contactIds: new Set(['c1']),
}

describe('parseActions', () => {
  it('keeps valid actions once', () => {
    expect(
      parseActions(
        [
          { type: 'assign', to: 'manager', extra: 1 },
          { type: 'notify', to: 'sara' },
          { type: 'notify', to: 'sara' },
          { type: 'notify', to: 'email:c1' },
          { type: 'tag', tag_id: 'urgent' },
          { type: 'pause_ai' },
        ],
        targets,
      ),
    ).toEqual([
      { type: 'assign', to: 'manager' },
      { type: 'notify', to: 'sara' },
      { type: 'notify', to: 'email:c1' },
      { type: 'tag', tag_id: 'urgent' },
      { type: 'pause_ai' },
    ])
  })

  it.each([
    [[]],
    ['assign'],
    [[{ type: 'assign', to: 'someone-elsewhere' }]],
    [[{ type: 'assign', to: 'email:c1' }]],
    [[{ type: 'notify', to: 'email:other-workspace' }]],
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
  const step = { id: 's1', after: 60, to: 'assigned' }
  const all: AlertPlan = { id: 'p1', audience: 'all', tag_id: null, steps: [step] }

  it('accepts the defaults and a manager from the team', () => {
    expect(parseSettings(DEFAULT_SETTINGS, targets)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ ...DEFAULT_SETTINGS, manager_id: 'sara' }, targets)?.manager_id).toBe(
      'sara',
    )
  })

  it('accepts steps for people and addresses, and puts them in order', () => {
    const steps = [
      { id: 'c', after: 180, to: 'owner' },
      { id: 'a', after: 60, to: 'email:c1' },
      { id: 'b', after: 120, to: 'omar' },
    ]
    const plans = [
      { id: 'p1', audience: 'new', tag_id: 'ignored', steps },
      { id: 'p2', audience: 'tag', tag_id: 'urgent', steps: [step] },
    ]
    expect(parseSettings({ ...DEFAULT_SETTINGS, plans }, targets)?.plans).toEqual([
      { id: 'p1', audience: 'new', tag_id: null, steps: [steps[1], steps[2], steps[0]] },
      plans[1],
    ])
  })

  it.each([
    [{ manager_id: 'stranger' }],
    [{ timezone: 'Mars/Base' }],
    [{ hours_only: true, work_days: [] }],
    [{ work_start: 1440 }],
    [{ plans: undefined }],
    [{ no_reply_on: true, plans: [] }],
    [{ plans: [{ ...all, steps: [] }] }],
    [{ plans: [{ ...all, steps: [{ ...step, after: 0 }] }] }],
    [{ plans: [{ ...all, steps: [{ ...step, after: 1.5 }] }] }],
    [{ plans: [{ ...all, steps: [{ ...step, after: 4321 }] }] }],
    [{ plans: [{ ...all, steps: [{ ...step, to: 'stranger' }] }] }],
    [{ plans: [{ ...all, steps: [{ ...step, to: 'email:c9' }] }] }],
    [{ plans: [{ ...all, steps: [step, step] }] }],
    [{ plans: [{ ...all, audience: 'tag', tag_id: 'deleted' }] }],
    [{ plans: [all, { ...all, steps: [{ ...step, id: 's2' }] }] }],
  ])('refuses %j', (change) => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...change }, targets)).toBeNull()
  })

  it('shows saved steps as they work once people and tags are gone', () => {
    const left = { ...all, steps: [step, { id: 's2', after: 90, to: 'left' }] }
    const untagged: AlertPlan = { ...all, id: 'p2', audience: 'tag', tag_id: 'deleted' }
    expect(currentPlans([untagged, left], targets)).toEqual([
      { ...all, steps: [step, { id: 's2', after: 90, to: 'manager' }] },
    ])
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
  const contact = (id: string, status: TeamContact['status']): [string, TeamContact] => [
    id,
    { id, name: id, email: `${id}@example.com`, status, token: 't' },
  ]
  const team: Team = {
    ownerId: 'owner',
    managerId: 'manager',
    memberIds: new Set(['owner', 'manager', 'sara']),
    contacts: new Map([
      contact('yes', 'confirmed'),
      contact('waiting', 'pending'),
      contact('no', 'stopped'),
    ]),
  }
  const member = (userId: string) => ({ kind: 'member', userId })

  it('is the person on the chat, else the manager', () => {
    const step = { recipient: 'assigned' as const }
    expect(stepRecipient({ ...step, assigned_agent_id: 'sara' }, team)).toEqual(member('sara'))
    expect(stepRecipient({ ...step, assigned_agent_id: null }, team)).toEqual(member('manager'))
    expect(stepRecipient({ ...step, assigned_agent_id: 'left' }, team)).toEqual(member('manager'))
  })

  it('is whoever the step names', () => {
    const step = { assigned_agent_id: 'sara' }
    expect(stepRecipient({ ...step, recipient: 'owner' }, team)).toEqual(member('owner'))
    expect(stepRecipient({ ...step, recipient: 'email:yes' }, team)).toMatchObject({
      kind: 'contact',
      contact: { email: 'yes@example.com' },
    })
  })

  it('is the manager when an address has not agreed, or is gone', () => {
    for (const id of ['waiting', 'no', 'removed']) {
      expect(recipientFor(team, `email:${id}`)).toEqual(member('manager'))
    }
  })

  it('knows when an address is still used', () => {
    const plan: AlertPlan = {
      id: 'p',
      audience: 'all',
      tag_id: null,
      steps: [{ id: 's', after: 5, to: 'email:yes' }],
    }
    expect(isContactUsed('yes', [], [plan])).toBe(true)
    expect(isContactUsed('yes', [{ actions: [{ type: 'notify', to: 'email:yes' }] }], [])).toBe(true)
    expect(isContactUsed('no', [{ actions: [{ type: 'pause_ai' }] }], [plan])).toBe(false)
  })

  it('waits for working hours when asked to', () => {
    const due = { after_minutes: 15, waiting_since: '2026-12-24T20:00:00+03:00' }
    const hours = { ...DEFAULT_SETTINGS, hours_only: true }
    const now = new Date('2026-12-27T09:10:00+03:00')
    expect(waitedLongEnough(due, DEFAULT_SETTINGS, now)).toBe(true)
    expect(waitedLongEnough(due, hours, now)).toBe(false)
    const later = new Date('2026-12-27T09:15:00+03:00')
    expect(waitedLongEnough(due, hours, later)).toBe(true)
    expect(waitedLongEnough({ ...due, after_minutes: 25 }, hours, later)).toBe(false)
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
    const people = {
      members: [{ id: 'sara', name: 'Sara' }],
      tags: [{ id: 'urgent', name: 'Urgent' }],
      contacts: [{ id: 'c1', name: 'Delivery', email: 'd@example.com', status: 'confirmed' as const }],
    }
    const draft = draftFrom(
      JSON.stringify({
        name: 'Late delivery',
        when: 'They complain about a late delivery',
        actions: [
          { type: 'assign', to: 'M1' },
          { type: 'assign', to: 'manager' },
          { type: 'tag', tag: 'T1' },
          { type: 'tag', tag: 'T7' },
          { type: 'notify', to: 'E1' },
          { type: 'notify', to: 'E4' },
          { type: 'refund' },
        ],
        not_possible: ['Give a refund', 3],
      }),
      people,
    )
    expect(draft).toEqual({
      name: 'Late delivery',
      when_text: 'They complain about a late delivery',
      actions: [
        { type: 'assign', to: 'sara' },
        { type: 'tag', tag_id: 'urgent' },
        { type: 'notify', to: 'email:c1' },
      ],
      not_possible: ['Give a refund'],
    })
  })
})
