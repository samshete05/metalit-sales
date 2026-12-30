import { describe, expect, it } from 'vitest'
import type { Connections, Message } from '@/types/domain'
import { stopped } from './rules'

const now = Date.parse('2026-12-30T12:00:00Z')
const got = (at: string, direction: Message['direction'] = 'received') => ({ direction, sentAt: at }) as Message
const on = { email: true, whatsapp: true, instagram: false } as Connections

describe('when a reply can be sent', () => {
  it('WhatsApp only within 24 hours of their last message', () => {
    expect(stopped({ channel: 'whatsapp', messages: [got('2026-12-29T12:30:00Z')] }, on, now)).toBeNull()
    expect(stopped({ channel: 'whatsapp', messages: [got('2026-12-29T11:30:00Z'), got('2026-12-30T11:00:00Z', 'sent')] }, on, now)).toContain('24 hours')
  })
  it('email at any time', () => expect(stopped({ channel: 'email', messages: [got('2026-01-01T00:00:00Z')] }, on, now)).toBeNull())
  it('nothing that is not connected', () => expect(stopped({ channel: 'instagram', messages: [got('2026-12-30T11:59:00Z')] }, on, now)).toContain('not connected'))
  it('the demo is never stopped', () => expect(stopped({ channel: 'instagram', messages: [] }, undefined, now)).toBeNull())
})
