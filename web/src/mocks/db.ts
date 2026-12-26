import { isLive } from '@/lib/config'
import type { Call, Conversation, Customer, Draft, Notice, Order, Quote, Review, Saved, Search, Sequence, Settings, Ticket } from '@/types/domain'
import { seed } from './seed'

export type Db = {
  settings: Settings
  records: Saved[]
  reviews: Review[]
  drafts: Draft[]
  sequences: Sequence[]
  calls: Call[]
  conversations: Conversation[]
  customers: Customer[]
  quotes: Quote[]
  orders: Order[]
  tickets: Ticket[]
  notices: Notice[]
  searches: (Search & { name: string | null; stoppedAt: number | null })[]
  counters: { quote: number; order: number; invoice: number; ticket: number }
}

// Demo and live keep separate data. Live starts empty, so invented hotels never sit beside real ones.
const KEY = `metalit-sales:${isLive ? 'live' : 'demo'}:v1`
const store = typeof localStorage === 'undefined' ? null : localStorage

function load(): Db {
  try {
    const saved = store?.getItem(KEY)
    if (saved) return JSON.parse(saved) as Db
  } catch {
    // Damaged data is replaced with a fresh copy.
  }
  return seed(!isLive)
}

export let db: Db = load()
export function persist() {
  try {
    store?.setItem(KEY, JSON.stringify(db))
  } catch {
    // Storage is full or blocked. The data then lasts until the page is reloaded.
  }
}
export function resetDb(withDemoData = !isLive) {
  db = seed(withDemoData)
  persist()
}
