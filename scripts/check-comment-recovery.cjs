const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const loadTypeScript = require('./load-typescript.cjs')

const owner = { id: '17841467908142441', business_account_id: '22', username: 'owner', access_token: 'test-token' }
owner.connection_id = crypto.randomUUID()
owner.token_expires_at = new Date(Date.now() + 60000).toISOString()
owner.sending_paused = false
const other = { ...owner, id: '999', business_account_id: '33', connection_id: crypto.randomUUID() }
const now = Date.now()
const iso = (minutes) => new Date(now - minutes * 60_000).toISOString()
const baseRule = {
  id: 'rule', is_active: true, created_at: iso(60), trigger_source: 'comment', trigger_type: 'keyword',
  trigger_value: 'price', specific_media_id: '11,12', response_content: { message: 'Here is the price' },
}
const fixtures = [
  { id: '101', text: 'price', timestamp: iso(10), from: { id: '10', username: 'reader' } },
  { id: '102', text: 'price', timestamp: iso(100), from: { id: '10', username: 'reader' } },
  { id: '103', text: 'price', timestamp: iso(1), from: { id: '10' } },
  { id: '104', text: 'price', timestamp: iso(7 * 24 * 60 + 1), from: { id: '10' } },
  { id: '105', text: 'price', timestamp: iso(10), from: { id: owner.business_account_id } },
  { id: '106', text: 'pricing', timestamp: iso(10), from: { id: '10' } },
  { id: '107', text: 'price', timestamp: iso(10), from: { id: '10' }, hidden: true },
]

function mockDatabase() {
  const events = new Map()
  const rules = [{ ...baseRule, user_id: owner.id }]
  const db = { rpc() { return { single: async () => ({ data: { status: 'allowed', credential: owner.access_token } }) } }, from(table) {
    const filters = []
    let operation = 'select'
    let record
    let single = false
    const query = {
      select() { return this }, order() { return this }, limit() { return this }, or() { return this },
      eq(key, value) { filters.push((row) => row[key] === value); return this },
      in(key, values) { filters.push((row) => values.includes(row[key])); return this },
      gt(key, value) { filters.push((row) => row[key] > value); return this },
      not(key) { filters.push((row) => row[key] != null); return this },
      insert(row) { operation = 'insert'; record = row; return this },
      update(row) { operation = 'update'; record = row; return this },
      delete() { operation = 'delete'; return this },
      single() { single = true; return this }, maybeSingle() { return this.single() },
      then(resolve) {
        const rows = (table === 'users' ? [owner, other] : table === 'automations' ? rules : [...events.values()])
          .filter((row) => filters.every((matches) => matches(row)))
        if (operation === 'insert') {
          if (events.has(record.id)) return resolve({ error: { code: '23505' } })
          events.set(record.id, record)
        }
        if (operation === 'update') for (const row of rows) Object.assign(row, record)
        if (operation === 'delete') for (const row of rows) events.delete(row.id)
        return resolve({ data: single ? rows[0] : rows, error: null })
      },
    }
    return query
  } }
  return { db, events }
}

const nextResponse = { json: (data, options) => ({ data, status: options?.status || 200 }) }
const request = (method, token, body, params = '', authorization = '') => ({
  method, nextUrl: new URL(`https://app.example/test?${params}`),
  cookies: { get: () => token && { value: token } },
  headers: { get: (name) => name === 'authorization' ? authorization : name === 'content-type' ? 'application/json' : null },
  json: async () => body,
})

async function run() {
  process.env.INSTAGRAM_APP_SECRET = 'instagram-test-secret'
  process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
  process.env.CRON_SECRET = 'cron-test-secret'
  const { db, events } = mockDatabase()
  const load = loadTypeScript({
    'next/server': { NextResponse: nextResponse },
    '@/lib/supabase-server': { getSupabaseServerClient: () => db },
    './supabase-server': { getSupabaseServerClient: () => db },
    './supabase-admin': { getSupabaseAdmin: () => db },
    'server-only': {},
    '@/lib/supabase-admin': { getSupabaseAdmin: () => db },
    '@/lib/supabase-migrate': { ensureSchema: async () => {} },
  })
  owner.access_token = load('lib/instagram-credentials.ts').encryptInstagramToken('test-token', owner.id, owner.connection_id)
  other.sending_paused = true
  const { automationPostIds, parseAutomationPosts } = load('lib/automation-posts.ts')
  const { matchCommentAutomation, matchStoryAutomation } = load('lib/automation-matching.ts')
  const { setInstagramSession, getInstagramSession } = load('lib/instagram-session.ts')
  const { deliverCommentAutomation } = load('lib/comment-automation.ts')
  const { findRecoveryComments } = load('lib/comment-recovery.ts')
  const past = load('app/api/instagram/past-comments/route.ts')
  const cron = load('app/api/cron/sweep-comments/route.ts')
  const webhook = load('app/api/instagram/webhook/route.ts')

  assert.deepEqual(automationPostIds('11'), ['11'])
  assert.equal(parseAutomationPosts('11, 12, 11'), '11,12')
  assert.throws(() => parseAutomationPosts('11,https://example.com'))
  const globalRule = { ...baseRule, id: 'global', specific_media_id: null }
  for (const id of ['11', '12']) assert.equal(matchCommentAutomation([globalRule, baseRule], id, 'price'), baseRule)
  assert.equal(matchCommentAutomation([globalRule, baseRule], '13', 'price'), globalRule)

  const reactionRule = { ...baseRule, trigger_source: 'story', trigger_type: 'reaction', trigger_value: '❤️', specific_media_id: '7' }
  const replyRule = { ...reactionRule, trigger_type: 'reply', trigger_value: 'details', specific_media_id: null }
  const story = (text, id = '7') => ({ message: { text, reply_to: { story: { id } } } })
  assert.equal(matchStoryAutomation([replyRule, reactionRule], story('❤')), reactionRule)
  assert.equal(matchStoryAutomation([reactionRule], { reaction: { action: 'react', reaction: 'love', story_id: '7' } }), reactionRule)
  assert.equal(matchStoryAutomation([reactionRule], { reaction: { action: 'unreact', reaction: 'love', story_id: '7' } }), undefined)
  assert.equal(matchStoryAutomation([reactionRule], { reaction: { action: 'react', reaction: 'love', mid: '7' } }), undefined)
  assert.equal(matchStoryAutomation([reactionRule], story('❤️', '8')), undefined)
  assert.equal(matchStoryAutomation([reactionRule, replyRule], story('Send details, please')), replyRule)

  let token
  setInstagramSession({ cookies: { set(name, value, options) {
    assert.equal(name, 'insta_session_v2')
    assert.equal(options.httpOnly, true)
    token = value
  } } }, owner.id, owner.connection_id)
  assert.equal(await getInstagramSession(request('GET', token)), owner.id)
  assert.equal(await getInstagramSession(request('GET', '{"userId":"17841467908142441"}')), null)
  assert.equal(await getInstagramSession(request('GET', `x${token}`)), null)
  const params = 'ruleId=rule&postId=11'
  assert.equal((await past.GET(request('GET', null, null, params))).status, 401)
  let otherToken
  setInstagramSession({ cookies: { set: (name, value) => { otherToken = value } } }, other.id, other.connection_id)
  assert.equal((await past.GET(request('GET', otherToken, null, params))).status, 404)
  assert.equal((await past.GET(request('GET', token, null, 'ruleId=rule&postId=99'))).status, 404)
  assert.equal((await cron.POST(request('POST'))).status, 401)

  const sends = []
  let rateLimited = false
  let networkError = false
  global.fetch = async (input, options) => {
    const url = new URL(input)
    assert.equal(url.host, 'graph.instagram.com')
    if (url.searchParams.get('fields') === 'owner') return Response.json({ owner: { id: owner.business_account_id } })
    if (url.pathname.endsWith('/comments')) {
      assert.equal(options.headers.Authorization, 'Bearer test-token')
      return Response.json(url.searchParams.has('after') ? { data: fixtures.slice(1) } : {
        data: fixtures.slice(0, 1), paging: { next: 'https://other.example/?after=next', cursors: { after: 'next' } },
      })
    }
    if (url.pathname.endsWith('/replies') && options.method !== 'POST') return Response.json({ data: [] })
    sends.push(JSON.parse(options.body))
    if (networkError) throw new Error('Mock connection interruption')
    if (rateLimited) return Response.json({ error: { code: 4 } }, { status: 429 })
    return Response.json({ id: 'message' })
  }

  assert.deepEqual((await findRecoveryComments(owner, [baseRule], '11')).map(({ comment }) => comment.id), ['101'])
  const preview = await past.GET(request('GET', token, null, params))
  assert.deepEqual(preview.data.comments.map((comment) => comment.id), ['102', '101'])
  const manual = () => past.POST(request('POST', token, { ruleId: 'rule', postId: '11', commentId: '102' }))
  assert.equal((await past.POST(request('POST', token, { ruleId: 'rule', postId: '11', commentId: '107' }))).status, 404)
  await Promise.all([manual(), manual()])
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '102').length, 1)

  other.sending_paused = true
  const sweep = () => cron.POST(request('POST', null, undefined, '', 'Bearer cron-test-secret'))
  assert.equal((await sweep()).data.privateReplies, 1)
  assert.equal((await sweep()).data.attempted, 0)
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '101').length, 1)
  assert.equal(sends.filter((send) => typeof send.message === 'string').length, 1)
  assert.equal(events.size, 3)

  const raw = JSON.stringify({ object: 'instagram', entry: [{ id: owner.business_account_id, messaging: [{ read: true }], changes: [
    { field: 'comments', value: { ...fixtures[0], media: { id: '11' } } },
    { field: 'comments', value: { ...fixtures[0], id: '108', media: { id: '12' } } },
  ] }] })
  const signature = 'sha256=' + crypto.createHmac('sha256', process.env.INSTAGRAM_APP_SECRET).update(raw).digest('hex')
  await webhook.POST({ arrayBuffer: async () => Buffer.from(raw), headers: { get: () => signature } })
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '101').length, 1, 'a later webhook must share the sweep claim')
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '108').length, 1, 'mixed webhook still delivers the selected second post')

  const testReply = (id) => deliverCommentAutomation(db, owner, baseRule, { id, text: 'price' }, { privateOnly: true })
  rateLimited = true
  assert.equal((await testReply('201')).private, 'rate_limited')
  rateLimited = false
  assert.equal((await testReply('201')).private, 'rate_limited')
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '201').length, 2)
  networkError = true
  assert.equal((await testReply('202')).private, 'uncertain')
  networkError = false
  assert.equal((await testReply('202')).private, 'uncertain')
  assert.equal(sends.filter((send) => send.recipient?.comment_id === '202').length, 1)

  console.log('PASS: multi-post rules, story event matching, signed recovery, comment windows, concurrent delivery and safe retries')
}

run().catch((error) => { console.error(error); process.exitCode = 1 })
