const assert = require('node:assert/strict')
const { createHmac, randomUUID } = require('node:crypto')
const { NextRequest, NextResponse } = require('next/server')
const loadTypeScript = require('./load-typescript.cjs')

process.env.NODE_ENV = 'production'
process.env.INSTAGRAM_APP_ID = 'synthetic-app'
process.env.INSTAGRAM_APP_SECRET = 'synthetic-signing-secret'
process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32)
process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI = 'https://app.example/api/instagram/callback'
process.env.DISABLE_WEBHOOK_SIGNATURE_CHECK = 'true'

const alice = { id: '111', business_account_id: '101', username: 'alice' }
const bob = { id: '222', business_account_id: '202', username: 'bob' }
const aliceRule = { id: randomUUID(), user_id: alice.id, is_active: true, trigger_source: 'dm',
  trigger_type: 'keyword', trigger_value: 'hi', response_content: { message: 'Alice reply', mark_seen: false } }
const bobRule = { ...aliceRule, id: randomUUID(), user_id: bob.id, response_content: { message: 'Bob reply', mark_seen: false } }
const aliceThread = { id: randomUUID(), user_id: alice.id, recipient_id: '301' }
const bobThread = { id: randomUUID(), user_id: bob.id, recipient_id: '302' }
const rows = {
  users: [alice, bob],
  automations: [aliceRule, bobRule],
  conversations: [aliceThread, bobThread],
  webhook_events: [],
  messages: [{ id: 'bob-secret', user_id: bob.id, conversation_id: bobThread.id, content: 'Bob inbox' }],
}
const db = {
  from(table) {
    const predicates = []
    let action = 'select'
    let input
    let one = false
    const query = {
      select() { return this },
      order() { return this },
      eq(key, value) { predicates.push((row) => row[key] === value); return this },
      not(key) { predicates.push((row) => row[key] != null); return this },
      maybeSingle() { one = true; return this },
      single() { one = true; return this },
      insert(row) { action = 'insert'; input = row; return this },
      update(patch) { action = 'update'; input = patch; return this },
      upsert(records) { action = 'upsert'; input = records[0]; return this },
      delete() { action = 'delete'; return this },
      then(resolve) {
        const tableRows = rows[table]
        assert.ok(tableRows, table)
        let result = tableRows.filter((row) => predicates.every((matches) => matches(row)))
        if (action === 'insert') {
          if (tableRows.some((row) => row.id === input.id)) return resolve({ error: { code: '23505' } })
          tableRows.push(input)
          result = [input]
        }
        if (action === 'upsert') {
          const existing = tableRows.find((row) => row.id === input.id)
          if (existing) Object.assign(existing, input)
          else tableRows.push(input)
        }
        if (action === 'update') for (const row of result) Object.assign(row, input)
        if (action === 'delete') rows[table] = tableRows.filter((row) => !result.includes(row))
        return resolve({ data: one ? result[0] ?? null : result, error: null })
      },
    }
    return query
  },
  rpc(name, args) {
    if (name === 'delete_instagram_account') {
      assert.equal(args.p_owner_id, bob.id)
      assert.match(args.p_request_hash, /^[a-f0-9]{64}$/)
      return Promise.resolve({ data: '12345678-1234-1234-1234-123456789012' })
    }
    assert.equal(name, 'reserve_instagram_send')
    const owner = rows.users.find((row) => row.id === args.p_owner_id && row.connection_id === args.p_connection_id)
    const inactive = args.p_rule_id && !rows.automations.some((r) => r.id === args.p_rule_id && r.user_id === owner?.id && r.is_active)
    const status = !owner?.access_token || Date.parse(owner.token_expires_at) <= Date.now() ? 'reconnect'
      : owner.sending_paused ? 'paused' : inactive ? 'inactive' : 'allowed'
    return { single: async () => ({ data: { status, credential: status === 'allowed' ? owner.access_token : null } }) }
  },
}
const server = { getSupabaseServerClient: () => db }
const load = loadTypeScript({
  'server-only': {},
  './supabase-admin': { getSupabaseAdmin: () => db },
  './supabase-server': server,
  '@/lib/supabase-server': server,
})
const { encryptInstagramToken, decryptInstagramToken } = load('lib/instagram-credentials.ts')
const { setInstagramSession } = load('lib/instagram-session.ts')
const route = (name) => load('app/api/' + name + '/route.ts')
const app = 'https://app.example/api/'
function sessionCookie(owner) {
  const response = new NextResponse()
  setInstagramSession(response, owner.id, owner.connection_id)
  assert.match(response.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=lax/i)
  return 'insta_session_v2=' + response.cookies.get('insta_session_v2').value
}
function request(path, cookie, method = 'GET', body) {
  return new NextRequest(app + path, {
    method, headers: { cookie: cookie || '', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
function webhook(entry, signatureIsValid = true) {
  const body = JSON.stringify({ object: 'instagram', entry: [entry] })
  const signature = createHmac('sha256', process.env.INSTAGRAM_APP_SECRET).update(body).digest('hex')
  return route('instagram/webhook').POST(new NextRequest(app + 'instagram/webhook', {
    method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + (signatureIsValid ? signature : '0'.repeat(64)) },
  }))
}
function message(owner, thread, mid, extra = {}) {
  return { id: owner.business_account_id, messaging: [{
    sender: { id: thread.recipient_id }, recipient: { id: owner.business_account_id },
    message: { mid, text: 'hi', ...extra },
  }] }
}

async function main() {
  const graphSends = []
  let oauthRequests = 0
  let uncertain = false
  for (const owner of rows.users) {
    owner.connection_id = randomUUID()
    owner.token_expires_at = new Date(Date.now() + 60_000).toISOString()
    owner.access_token = encryptInstagramToken(owner.username + '-token', owner.id, owner.connection_id)
  }
  assert.equal(decryptInstagramToken(alice.access_token, bob.id, bob.connection_id), null)
  const aliceCookie = sessionCookie(alice)
  const bobCookie = sessionCookie(bob)
  global.fetch = async (input, options) => {
    const url = new URL(input)
    assert.equal(url.searchParams.has('access_token'), false)
    assert.equal(url.searchParams.has('client_secret'), false)
    if (url.origin === 'https://api.instagram.com') {
      oauthRequests++
      assert.equal(url.pathname, '/oauth/access_token')
      assert.equal(options.body.get('client_secret'), process.env.INSTAGRAM_APP_SECRET)
      return new Response('{"access_token":"new-token","user_id":17841467908142441,"expires_in":3600}')
    }
    assert.equal(url.origin, 'https://graph.instagram.com')
    if (url.pathname.endsWith('/me')) {
      assert.equal(options.headers.Authorization, 'Bearer new-token')
      return Response.json({ user_id: '707', username: 'new-account' })
    }
    assert.equal(options.method, 'POST')
    graphSends.push({ token: options.headers.Authorization, ...JSON.parse(options.body) })
    if (uncertain) throw new DOMException('Timed out', 'TimeoutError')
    return Response.json({ message_id: 'out-' + graphSends.length })
  }

  const login = route('instagram/login').GET()
  const loginState = new URL(login.headers.get('location')).searchParams.get('state')
  assert.equal(login.cookies.get('insta_oauth_state').value, loginState)
  const callback = route('instagram/callback')
  const callbackCookie = 'insta_oauth_state=' + loginState
  const rejectedLogin = await callback.GET(request('instagram/callback?state=wrong&code=synthetic', callbackCookie))
  assert.equal(new URL(rejectedLogin.headers.get('location')).search, '?instagram=retry')
  assert.equal(oauthRequests, 0)
  const acceptedLogin = await callback.GET(request('instagram/callback?state=' + loginState + '&code=synthetic', callbackCookie))
  assert.equal(new URL(acceptedLogin.headers.get('location')).pathname, '/dashboard')
  assert.equal(oauthRequests, 1)
  const connected = rows.users.find((row) => row.id === '17841467908142441')
  assert.equal(decryptInstagramToken(connected.access_token, connected.id, connected.connection_id), 'new-token')
  assert.equal(acceptedLogin.headers.get('location').includes('synthetic'), false)

  for (const path of ['inbox/conversations', 'automations', 'instagram/media', 'dashboard/stats', 'ice-breakers', 'groq/auto-reply', 'business-profile']) {
    assert.equal((await route(path).GET(request(path + '?userId=' + bob.id, aliceCookie))).status, 401, path)
  }
  const messagesPath = 'inbox/messages?conversationId=' + bobThread.id
  assert.equal((await route('inbox/messages').GET(request(messagesPath, aliceCookie))).status, 404)
  assert.equal((await (await route('inbox/messages').GET(request(messagesPath, bobCookie))).json())[0].content, 'Bob inbox')
  await route('automations').DELETE(request('automations?id=' + bobRule.id, aliceCookie, 'DELETE'))
  assert.ok(rows.automations.includes(bobRule))
  const manual = (recipientId, userId = alice.id) => route('inbox/send').POST(
    request('inbox/send', aliceCookie, 'POST', { userId, recipientId, message: 'Manual reply' }))
  assert.equal((await manual(bobThread.recipient_id, bob.id)).status, 401)
  assert.equal((await manual(bobThread.recipient_id)).status, 404)
  assert.equal(graphSends.length, 0)

  const event = message(alice, aliceThread, 'first-dm')
  assert.equal((await webhook(event, false)).status, 401)
  assert.equal(rows.webhook_events.length, 0)
  assert.equal((await webhook({ ...event, id: bob.business_account_id })).status, 200)
  assert.equal(rows.webhook_events.length, 0)
  assert.equal(graphSends.length, 0)
  await Promise.all([webhook(event), webhook(event)])
  await webhook(event)
  await webhook(message(bob, bobThread, 'first-dm'))
  assert.deepEqual(graphSends.map((send) => send.token), ['Bearer alice-token', 'Bearer bob-token'])

  const storyRule = { ...aliceRule, id: randomUUID(), trigger_source: 'story', trigger_type: 'reply' }
  rows.automations.push(storyRule)
  const story = message(alice, aliceThread, 'story-reply', { reply_to: { story: { id: '606' } } })
  await Promise.all([webhook(story), webhook(story)])
  assert.equal(graphSends.length, 3)
  rows.automations = rows.automations.filter((rule) => rule.user_id !== alice.id)
  await webhook(message(alice, aliceThread, 'inbox-without-rules'))
  assert.ok(rows.messages.some((row) => row.id === 'ig_in:' + alice.id + ':inbox-without-rules'))
  assert.equal(graphSends.length, 3)
  rows.automations.push(aliceRule)

  const sessionRoute = route('instagram/session')
  const pause = () => sessionRoute.PATCH(request('instagram/session', aliceCookie, 'PATCH', { sendingPaused: true }))
  assert.equal((await pause()).status, 200)
  await webhook(message(alice, aliceThread, 'while-paused'))
  assert.equal((await manual(aliceThread.recipient_id)).status, 409)
  assert.equal(graphSends.length, 3)
  await sessionRoute.PATCH(request('instagram/session', aliceCookie, 'PATCH', { sendingPaused: false }))
  uncertain = true
  const ambiguous = message(alice, aliceThread, 'ambiguous')
  await webhook(ambiguous)
  await webhook(ambiguous)
  assert.equal(graphSends.length, 4)
  uncertain = false

  alice.token_expires_at = new Date(Date.now() - 1000).toISOString()
  const expired = await manual(aliceThread.recipient_id)
  assert.equal(expired.status, 401)
  assert.match((await expired.json()).error, /reconnect/i)
  assert.equal((await (await sessionRoute.GET(request('instagram/session', aliceCookie))).json()).needsReconnect, true)
  assert.equal((await sessionRoute.DELETE(request('instagram/session', aliceCookie, 'DELETE'))).status, 204)
  assert.equal(alice.access_token, null)
  await webhook(message(alice, aliceThread, 'while-disconnected'))
  assert.equal((await manual(aliceThread.recipient_id)).status, 401)
  assert.equal(graphSends.length, 4)

  const deletion = route('instagram/delete-data')
  const payload = Buffer.from(JSON.stringify({
    algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000), user_id: bob.id,
  })).toString('base64url')
  const signature = createHmac('sha256', process.env.INSTAGRAM_APP_SECRET).update(payload).digest('base64url')
  const deletionRequest = (signed_request) => new NextRequest(app + 'instagram/delete-data', {
    method: 'POST', body: new URLSearchParams({ signed_request }),
  })
  assert.equal((await deletion.POST(deletionRequest('invalid'))).status, 401)
  assert.match((await (await deletion.POST(deletionRequest(signature + '.' + payload))).json()).url, /confirmation_code=/)

  console.log('PASS: OAuth state, encrypted credentials, two-account isolation, signature rejection, replay, pause, expiry, disconnect and signed deletion')
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
