/*
 * A small copy of Shreyash's backend, Supabase login and the research engine, for tests on this computer.
 * Every name here is made up. It is never part of the website build. Any email and password can sign in.
 * To test a slow server: FAKE_DELAY_MS=7000 npm run fake:backend, or open /control?delay=7000 while it runs.
 */
import { createServer } from 'node:http'

let delay = Number(process.env.FAKE_DELAY_MS) || 0
const id = (kind, n) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const cities = ['Testville', 'Sampleton', 'Mockpur', 'Demo Hills']
const STATUS = ['NEW', 'QUALIFIED', 'CONTACTED', 'IN_DISCUSSION', 'WON', 'LOST']
const types = ['hotel', 'resort', 'villa']

const organizations = Array.from({ length: 130 }, (_, n) => ({
  id: id('a', n), name: `Made-up Property ${n + 1}`, city: cities[n % 4], state: 'Test State', type: types[n % 3], website: n % 5 ? `https://property-${n + 1}.example.com/` : null,
  starCategory: n % 4 ? (n % 5) + 1 : null, isLuxury: n % 3 === 0, hasOutdoorSpace: n % 4 === 0 ? true : null, roomCount: n % 2 ? 20 + n : null, propertyCount: 1,
}))
const leads = organizations.map((o, n) => ({
  id: id('b', n), organizationId: o.id, status: STATUS[n % 6], priority: ['LOW', 'MEDIUM', 'HIGH', 'HOT', null][n % 5],
  score: n % 7 === 6 ? null : (n * 37) % 101, scoreBand: null, completeness: 50, lastScoredAt: '2026-12-20T09:00:00Z', createdAt: '2026-12-19T09:00:00Z',
}))
// The real backend does not send these two fields yet. Here only a few leads have them, to test the follow-up plan.
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString()
Object.assign(leads[2], { firstEmailAt: daysAgo(8), followUpsDone: 0 }) // Follow-up email is due.
Object.assign(leads[8], { firstEmailAt: daysAgo(11), followUpsDone: 1 }) // Call is due.
Object.assign(leads[14], { firstEmailAt: daysAgo(15), followUpsDone: 2 }) // Last email is due.
Object.assign(leads[20], { firstEmailAt: daysAgo(2), followUpsDone: 0 }) // Later.
Object.assign(leads[26], { firstEmailAt: daysAgo(20), followUpsDone: 3 }) // The plan is finished.
leads[5].score = 'not a number' // One bad lead, to test that the list keeps working.
const contacts = [
  { id: id('c', 1), organizationId: id('a', 0), name: 'Test Person One', designation: 'General Manager', email: 'gm@property-1.example.com', phone: '+910000000001', verificationStatus: 'verified', sourceUrl: 'https://property-1.example.com/contact' },
  { id: id('c', 2), organizationId: id('a', 0), name: null, designation: 'Purchase', email: 'purchase@property-1.example.com', phone: null, verificationStatus: 'unverified' },
  { id: id('c', 3), organizationId: id('a', 0), name: 42, designation: 'Bad row', email: null, phone: null },
  // Property 3: the owner is best. The General Manager said no, and the purchase email is not valid.
  { id: id('c', 5), organizationId: id('a', 2), name: 'Test Sales', designation: 'Sales Manager', email: 'sales@property-3.example.com', phone: null, verificationStatus: 'verified' },
  { id: id('c', 6), organizationId: id('a', 2), name: 'Test Refuser', designation: 'General Manager', email: 'gm@property-3.example.com', phone: null, verificationStatus: 'verified', consentStatus: 'OPTED_OUT' },
  { id: id('c', 7), organizationId: id('a', 2), name: 'Test Owner', designation: 'Owner', email: 'owner@property-3.example.com', phone: null, verificationStatus: 'verified' },
  { id: id('c', 8), organizationId: id('a', 2), name: null, designation: 'Purchase', email: 'purchase@property-3.example.com', phone: null, verificationStatus: 'invalid' },
  { id: id('c', 9), organizationId: id('a', 3), name: 'Test Buyer', designation: 'Purchase', email: 'purchase@property-4.example.com', phone: '+910000000004', verificationStatus: 'verified' },
  { id: id('c', 4), organizationId: id('a', 1), name: null, designation: null, email: null, phone: '+910000000002', verificationStatus: null },
]
const summary = {
  data: { organizations: organizations.length, contacts: contacts.length, leads: leads.length, pendingApprovals: 0, leadsByStatus: {}, leadsByBand: {}, organizationsByType: {} }, meta: { sendingEnabled: false },
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const session = (email) => {
  const user = { id: id('d', 1), aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const expires_at = Math.floor(Date.now() / 1000) + 3600
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email, exp: expires_at })}.ZmFrZQ`, token_type: 'bearer', expires_in: 3600, expires_at, refresh_token: 'fake', user }
}

const at = '2026-12-27T09:00:00Z'
const search = {
  id: 's1', query: 'Testville', kind: 'hotel', cities: ['Testville'], filters: { region: null, terrain: null, climate: null, propertyType: null, outdoorOnly: false }, limit: 7,
  status: 'done', step: 'finished', counts: { found: 1, checked: 1, skipped: 0, suitable: 1, review: 0 }, notes: [], error: null, createdAt: at, finishedAt: at,
}
const record = {
  id: 'hotel-fake1', kind: 'hotel', name: 'Made-up Search Result', city: 'Testville', state: 'Test State', website: 'https://result.example.com/', placeId: null,
  facts: [{ key: 'outdoor_space', label: 'Outdoor space', value: true, sourceUrl: 'https://result.example.com/', sourceSentence: 'A made-up sentence about a garden.', checkedAt: at, status: 'confirmed', problem: null },
    ...[['fire_dining', 'Bonfire or outdoor dining', 'Made-up al fresco dining with a valley view.'], ['weddings', 'Hosts weddings', 'Made-up weddings for 200 guests.'], ['luxury', 'Luxury property', 'A made-up luxury hotel.']]
      .map(([key, label, sourceSentence]) => ({ key, label, value: true, sourceUrl: 'https://result.example.com/', sourceSentence, checkedAt: at, status: 'confirmed', problem: null })),
    { key: 'cold_location', label: 'Cold location', value: true, sourceUrl: null, sourceSentence: "From Metalit's destinations list", checkedAt: at, status: 'confirmed', problem: null }],
  contacts: [{ id: 'hotel-fake1-c1', name: null, role: 'Purchase', email: 'purchase@result.example.com', phone: null, belongsTo: 'hotel', status: 'verified', confirmedByPerson: false, sourceUrl: 'https://result.example.com/contact', sourceSentences: ['Purchase department: purchase@result.example.com'], checkedAt: at }],
  score: 50, scoreReasons: [{ label: 'Outdoor space', points: 30, max: 30 }, { label: 'Contact on the official website', points: 20, max: 20, why: 'Purchase department: purchase@result.example.com', sourceUrl: 'https://result.example.com/contact' }], outcome: 'suitable', outcomeReason: null, checkedAt: at,
}

/** Two more hotels, so the product suggestions differ. */
const rooftop = { ...record, id: 'hotel-fake2', name: 'Made-up Rooftop Hotel', facts: [{ ...record.facts[0], key: 'open_space', label: 'Lawn, terrace, rooftop or garden', sourceSentence: 'A made-up rooftop by the sea.' }, { ...record.facts[4], value: false }] }
const plain = { ...record, id: 'hotel-fake3', name: 'Made-up Plain Hotel', facts: record.facts.slice(2, 4) }

function answer(method, url, body, headers) {
  const p = url.pathname
  if (p === '/auth/v1/token') return [200, session(body?.email ?? 'manager@example.com')]
  if (p === '/auth/v1/user') return [200, session('manager@example.com').user]
  if (p === '/auth/v1/logout') return [204]
  if (p.startsWith('/engine')) {
    const e = p.slice('/engine'.length)
    if (e === '/health') return [200, { ok: true }]
    if (!headers.authorization) return [401, { detail: 'Sign in to use Research.' }]
    if (e === '/status') return [200, { ok: true, searches: { used: 1, limit: 10 }, google: true, brave: false, llm: 'rules' }]
    if (e === '/searches' && method === 'GET') return [200, [search]]
    if (e === '/searches/s1') return [200, search]
    if (e === '/searches/s1/results') return [200, [record, rooftop, plain]]
    return [404, { detail: 'The fake engine cannot do this.' }]
  }
  if (!p.startsWith('/api/v1/')) return [404, { error: { code: 'NOT_FOUND' } }]
  if (!headers.authorization) return [401, { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }]
  const change = /^\/api\/v1\/leads\/([^/]+)$/.exec(p)
  if (method === 'PATCH' && change) {
    const lead = leads.find((l) => l.id === change[1])
    if (!lead) return [404, { error: { code: 'NOT_FOUND' } }]
    if (!body || Object.keys(body).some((k) => !['status', 'priority'].includes(k)) || (body.status && !STATUS.includes(body.status))) return [400, { error: { code: 'VALIDATION_ERROR' } }]
    Object.assign(lead, body)
    console.log(`Changed lead ${lead.id}: ${JSON.stringify(body)}`)
    return [200, { data: lead, meta: {} }]
  }
  if (method !== 'GET') return [405, { error: { code: 'METHOD_NOT_ALLOWED' } }]
  const path = p.slice('/api/v1'.length)
  const limit = Number(url.searchParams.get('limit') ?? 25)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const list = (rows) => [200, { data: rows.slice(offset, offset + limit), meta: { limit, offset } }]
  if (path === '/me') return [200, { data: { id: id('d', 1), name: 'Test Manager', role: 'MEMBER' }, meta: {} }]
  if (path === '/dashboard/summary') return [200, summary]
  const rows = { leads, organizations, contacts }
  const [, name, one, sub] = path.split('/')
  if (!Object.hasOwn(rows, name)) return [404, { error: { code: 'NOT_FOUND' } }]
  if (!one) return list(rows[name])
  const found = rows[name].find((r) => r.id === one)
  if (!found) return [404, { error: { code: 'NOT_FOUND' } }]
  if (sub === 'scores') return [200, { data: found.score == null ? [] : [{ id: id('e', 1), score: found.score, createdAt: at }] }]
  return [200, { data: found, meta: {} }]
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const cors = { 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  if (url.pathname === '/control') {
    delay = Number(url.searchParams.get('delay')) || 0
    return res.writeHead(200, cors).end(JSON.stringify({ delay }))
  }
  let text = ''
  for await (const part of req) text += part
  let body = null
  try { body = JSON.parse(text) } catch { /* no body */ }
  const [status, data] = answer(req.method, url, body, req.headers)
  setTimeout(() => res.writeHead(status, cors).end(data === undefined ? undefined : JSON.stringify(data)), delay)
}).listen(8787, '127.0.0.1', () => console.log('Fake backend with made-up data: http://localhost:8787'))
