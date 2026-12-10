const loadTypeScript = require('./load-typescript.cjs')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')

async function test(matched, profileFails = false, story = false) {
  let releaseProfile
  const profileGate = new Promise(resolve => { releaseProfile = resolve })
  const sent = []
  let finished = false
  const saved = []
  const user = { id: '22', business_account_id: '11', access_token: 'fake', username: 'owner', connection_id: 'session', token_expires_at: new Date(Date.now()+60000).toISOString() }
  const db = { from(table) {
    let inserted
    const query = {
      select() { return this }, eq() { return this }, not() { return this }, order() { return this },
      update() { return this }, insert(row) { inserted = row; return this },
      single() { return this }, maybeSingle() { return this },
      then(resolve, reject) {
        let data = null
        if (table === 'users') data = user
        if (table === 'automations') {
          data = [{ id: 'rule', trigger_source: 'dm', trigger_type: 'keyword', trigger_value: 'price', response_content: { message: '499' } }]
          if (story) data.push({ id: 'story', trigger_source: 'story', trigger_type: 'reply', trigger_value: 'price', response_content: { message: 'story reply' } })
        }
        if (table === 'conversations' && inserted) data = { id: 'conv' }
        if (table === 'messages' && inserted) saved.push(inserted)
        return Promise.resolve({ data }).then(resolve, reject)
      },
    }
    return query
  } }
  const mocks = {
    'next/server': { NextResponse: { json: data => data } },
    '@/lib/supabase-server': { getSupabaseServerClient: async () => db },
    './instagram-credentials': { decryptInstagramToken: () => 'fake' },
    './supabase-server': { getSupabaseServerClient: () => db },
    './supabase-admin': {},
    '@/lib/instagram-api': {
      fetchProfile: async () => { await profileGate; if (profileFails) throw Error('profile unavailable'); return { username: 'sender' } },
      sendTextDM: async (token, recipient, message) => { sent.push(message); return { ok: true } },
      sendSenderAction: async () => ({ ok: true }),
    },
    '@/lib/ai-reply': {}, '@/lib/unlock-tracking': { unlockKey: () => 'key' },
  }
  process.env.INSTAGRAM_APP_SECRET = 'test-secret'
  // Relative imports from the shared response sender use the same Graph mock.
  mocks['./instagram-api'] = mocks['@/lib/instagram-api']
  const webhook = loadTypeScript(mocks)('app/api/instagram/webhook/route.ts')
  const message = { mid: 'incoming', text: matched ? 'price' : 'unmatched' }
  if (story) message.reply_to = { story: { id: 'story-media' } }
  const raw = JSON.stringify({ object: 'instagram', entry: [{ id: '11', messaging: [{ sender: { id: '33' }, recipient: { id: '11' }, message }] }] })
  const signature = 'sha256=' + crypto.createHmac('sha256', 'test-secret').update(raw).digest('hex')
  const response = webhook.POST({ arrayBuffer: async () => Buffer.from(raw), headers: { get: () => signature } }).then(value => { finished = true; return value })
  await new Promise(resolve => setImmediate(resolve))
  const expected = matched ? [story ? 'story reply' : '499'] : []
  assert.deepEqual(sent, expected, 'automation replies must not wait for profile lookup')
  assert.equal(finished, false, 'webhook must join pending inbox work, even without a match')
  releaseProfile()
  assert.deepEqual(await response, { ok: true })
  assert.deepEqual(sent, expected, 'never send twice')
  if (!profileFails) {
    assert.equal(saved.filter(row => row.is_from_instagram).length, 1)
    assert.equal(saved.filter(row => !row.is_from_instagram).length, matched && !story ? 1 : 0)
  }
}
async function main() {
  await test(true)
  await test(false)
  await test(true, true)
  await test(true, false, true)
  console.log('PASS: replies precede profile completion; inbox work is joined; matching story automation sends one reply')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
