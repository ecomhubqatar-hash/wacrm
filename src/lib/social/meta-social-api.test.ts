import { describe, expect, it, vi } from 'vitest'

import { listPagesForToken, sendSocialMessage, MetaSocialError } from './meta-social-api'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

describe('listPagesForToken', () => {
  it('lists pages with their tokens and Instagram accounts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            id: 'P1',
            name: 'EcomHub',
            access_token: 'PAGE_TOKEN',
            instagram_business_account: { id: 'IG1', username: 'ecomhub' },
          },
        ],
      }),
    )
    const pages = await listPagesForToken('USER', fetchImpl as unknown as typeof fetch)
    expect(pages).toEqual([
      {
        pageId: 'P1',
        pageName: 'EcomHub',
        pageAccessToken: 'PAGE_TOKEN',
        instagram: { id: 'IG1', username: 'ecomhub', name: null },
      },
    ])
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/me/accounts')
  })

  it('treats a Page token as the Page itself', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'nonexisting field (accounts)', code: 100 } }, 400),
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'P1', name: 'EcomHub', category: 'Shopping' }))
    const pages = await listPagesForToken('PAGE', fetchImpl as unknown as typeof fetch)
    expect(pages).toHaveLength(1)
    expect(pages[0]).toMatchObject({ pageId: 'P1', pageAccessToken: 'PAGE', instagram: null })
  })

  it("surfaces Meta's error when neither works", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { message: 'Invalid OAuth access token', code: 190 } }, 400))
    await expect(listPagesForToken('BAD', fetchImpl as unknown as typeof fetch)).rejects.toThrow(
      MetaSocialError,
    )
  })
})

describe('sendSocialMessage', () => {
  it('sends Messenger text with messaging_type RESPONSE', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ message_id: 'mid.1' }))
    const mid = await sendSocialMessage(
      {
        platform: 'messenger',
        pageId: 'P1',
        pageAccessToken: 'T',
        recipientId: 'PSID',
        text: 'Hello',
      },
      fetchImpl as unknown as typeof fetch,
    )
    expect(mid).toBe('mid.1')
    const [url, init] = fetchImpl.mock.calls[0]
    expect(String(url)).toContain('/P1/messages')
    expect(JSON.parse(init.body)).toEqual({
      recipient: { id: 'PSID' },
      message: { text: 'Hello' },
      messaging_type: 'RESPONSE',
    })
  })

  it('sends an Instagram image attachment', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ message_id: 'ig.1' }))
    await sendSocialMessage(
      {
        platform: 'instagram',
        pageId: 'P1',
        pageAccessToken: 'T',
        recipientId: 'IGSID',
        attachment: { kind: 'image', url: 'https://x/y.jpg' },
      },
      fetchImpl as unknown as typeof fetch,
    )
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.messaging_type).toBeUndefined()
    expect(body.message.attachment).toEqual({
      type: 'image',
      payload: { url: 'https://x/y.jpg', is_reusable: false },
    })
  })
})
