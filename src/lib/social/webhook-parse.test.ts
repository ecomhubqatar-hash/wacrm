import { describe, expect, it } from 'vitest'

import {
  contentTypeForAttachment,
  parseSocialWebhook,
  platformForObject,
  previewForInbound,
} from './webhook-parse'

describe('platformForObject', () => {
  it('maps Meta webhook objects to channels', () => {
    expect(platformForObject('page')).toBe('messenger')
    expect(platformForObject('instagram')).toBe('instagram')
    expect(platformForObject('whatsapp_business_account')).toBeNull()
    expect(platformForObject(undefined)).toBeNull()
  })
})

describe('parseSocialWebhook', () => {
  it('reads a Messenger text message', () => {
    const out = parseSocialWebhook({
      object: 'page',
      entry: [
        {
          id: 'PAGE1',
          time: 1,
          messaging: [
            {
              sender: { id: 'PSID1' },
              recipient: { id: 'PAGE1' },
              timestamp: 1_700_000_000_000,
              message: { mid: 'm_1', text: 'Hi, is this in stock?' },
            },
          ],
        },
      ],
    })
    expect(out).toEqual([
      {
        platform: 'messenger',
        channelExternalId: 'PAGE1',
        senderId: 'PSID1',
        mid: 'm_1',
        timestamp: 1_700_000_000_000,
        text: 'Hi, is this in stock?',
        attachments: [],
        replyToMid: null,
        postbackPayload: null,
      },
    ])
  })

  it('reads an Instagram image and a reply', () => {
    const [m] = parseSocialWebhook({
      object: 'instagram',
      entry: [
        {
          id: 'IG1',
          messaging: [
            {
              sender: { id: 'IGSID1' },
              recipient: { id: 'IG1' },
              timestamp: 5,
              message: {
                mid: 'ig_m',
                attachments: [{ type: 'image', payload: { url: 'https://cdn/x.jpg' } }],
                reply_to: { mid: 'ig_prev' },
              },
            },
          ],
        },
      ],
    })
    expect(m.platform).toBe('instagram')
    expect(m.attachments).toEqual([{ type: 'image', url: 'https://cdn/x.jpg' }])
    expect(m.replyToMid).toBe('ig_prev')
    expect(previewForInbound(m)).toBe('[image]')
  })

  it('drops echoes, deletions, reads and our own sends', () => {
    const out = parseSocialWebhook({
      object: 'page',
      entry: [
        {
          id: 'PAGE1',
          messaging: [
            { sender: { id: 'PAGE1' }, message: { mid: 'a', text: 'from us' } },
            { sender: { id: 'P' }, message: { mid: 'b', text: 'x', is_echo: true } },
            { sender: { id: 'P' }, message: { mid: 'c', is_deleted: true } },
            { sender: { id: 'P' } },
          ],
        },
      ],
    })
    expect(out).toEqual([])
  })

  it('turns a postback into a text message', () => {
    const [m] = parseSocialWebhook({
      object: 'page',
      entry: [
        {
          id: 'PAGE1',
          messaging: [
            {
              sender: { id: 'P' },
              timestamp: 9,
              postback: { mid: 'pb1', title: 'Order status', payload: 'ORDER' },
            },
          ],
        },
      ],
    })
    expect(m.text).toBe('Order status')
    expect(m.postbackPayload).toBe('ORDER')
    expect(m.mid).toBe('pb1')
  })

  it('ignores WhatsApp payloads', () => {
    expect(parseSocialWebhook({ object: 'whatsapp_business_account', entry: [] })).toEqual([])
  })
})

describe('contentTypeForAttachment', () => {
  it('maps file and unknown types to document', () => {
    expect(contentTypeForAttachment('video')).toBe('video')
    expect(contentTypeForAttachment('file')).toBe('document')
  })
})
