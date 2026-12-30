import type { Channel, Connections, Conversation } from '@/types/domain'

export const channelName: Record<Channel, string> = { email: 'Email', whatsapp: 'WhatsApp', instagram: 'Instagram' }
const DAY = 864e5

/** Why a reply cannot be sent now, or null. The engine checks the same again. The demo has no connections, so it never stops. */
export function stopped(c: Pick<Conversation, 'channel' | 'messages'>, on: Connections | undefined, now = Date.now()): string | null {
  if (!on) return null
  const name = channelName[c.channel]
  if (!on[c.channel]) return `${name} is not connected yet, so you cannot reply from here.`
  if (c.channel === 'email') return null
  const last = Math.max(0, ...c.messages.filter((m) => m.direction === 'received').map((m) => Date.parse(m.sentAt)))
  return now - last > DAY ? `${name} allows a reply only within 24 hours of their last message. Send an email or call them.` : null
}
