import { describe, it, expect } from 'vitest'
import {
  describeCoexMessage,
  historyStatus,
  isCoexistenceField,
  isFromBusiness,
  isSkippedEchoType,
  metaTimestampToIso,
} from './coexistence'

describe('coexistence helpers', () => {
  it('recognises the three coexistence webhook fields only', () => {
    expect(isCoexistenceField('smb_message_echoes')).toBe(true)
    expect(isCoexistenceField('history')).toBe(true)
    expect(isCoexistenceField('smb_app_state_sync')).toBe(true)
    expect(isCoexistenceField('messages')).toBe(false)
    expect(isCoexistenceField(undefined)).toBe(false)
  })

  it('describes text, captions, placeholders and unknown types', () => {
    expect(describeCoexMessage({ id: '1', timestamp: '1', type: 'text', text: { body: 'hi' } }))
      .toEqual({ contentType: 'text', contentText: 'hi' })
    expect(describeCoexMessage({ id: '1', timestamp: '1', type: 'image', image: { caption: 'shoe' } }))
      .toEqual({ contentType: 'text', contentText: 'shoe' })
    expect(describeCoexMessage({ id: '1', timestamp: '1', type: 'document', document: { filename: 'a.pdf' } }))
      .toEqual({ contentType: 'text', contentText: 'a.pdf' })
    expect(describeCoexMessage({ id: '1', timestamp: '1', type: 'media_placeholder' }))
      .toEqual({ contentType: 'text', contentText: '[media]' })
    expect(describeCoexMessage({ id: '1', timestamp: '1', type: 'sticker' }))
      .toEqual({ contentType: 'text', contentText: '[sticker]' })
  })

  it('matches the business number regardless of formatting', () => {
    expect(isFromBusiness('97430902881', '+974 3090 2881')).toBe(true)
    expect(isFromBusiness('97455555555', '+974 3090 2881')).toBe(false)
    expect(isFromBusiness(undefined, '+974 3090 2881')).toBe(false)
  })

  it('maps history statuses onto the allowed set', () => {
    expect(historyStatus('READ')).toBe('read')
    expect(historyStatus('DELIVERED')).toBe('delivered')
    expect(historyStatus('PLAYED')).toBe('read')
    expect(historyStatus('PENDING')).toBe('sent')
    expect(historyStatus(undefined)).toBe('sent')
  })

  it('skips non-message echo types and converts timestamps', () => {
    expect(isSkippedEchoType('revoke')).toBe(true)
    expect(isSkippedEchoType('edit')).toBe(true)
    expect(isSkippedEchoType('text')).toBe(false)
    expect(metaTimestampToIso('1739321024')).toBe('2025-02-12T00:43:44.000Z')
  })
})
