const assert = require('node:assert/strict')
const loadTypeScript = require('./load-typescript.cjs')

process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY = 'bb'.repeat(32)
const sender = { ownerId: '123', connectionId: '11111111-1111-1111-1111-111111111111' }
let credential
const load = loadTypeScript({
  'server-only': {},
  './supabase-admin': {
    getSupabaseAdmin: () => ({
      rpc: () => ({ single: async () => ({ data: { status: 'allowed', credential } }) }),
    }),
  },
})

async function main() {
  credential = load('lib/instagram-credentials.ts').encryptInstagramToken('fake', sender.ownerId, sender.connectionId)
  const ig = load('lib/instagram-api.ts')
  const reply = () => ig.sendTextDM(sender, { id: '456' }, 'hello')
  global.fetch = async (_, options) => {
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.headers.Authorization, 'Bearer fake')
    assert.equal(JSON.parse(options.body).message.text, 'hello')
    return Response.json({ message_id: 'test' })
  }
  assert.deepEqual(await reply(), { ok: true, id: 'test' })
  global.fetch = async () => Response.json({ error: { code: 4 } }, { status: 503 })
  assert.equal((await reply()).reason, 'uncertain')
  let attempts = 0
  global.fetch = async () => {
    attempts++
    throw new DOMException('Timed out', 'TimeoutError')
  }
  assert.equal((await reply()).reason, 'uncertain')
  assert.equal(attempts, 1)

  const ai = load('lib/ai-reply.ts')
  global.fetch = async (_, options) => {
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.redirect, 'error')
    return Response.json({ choices: [{ message: { content: ' reply ' } }] })
  }
  assert.equal(await ai.generateAIReply('hello', '', [], 'fake'), 'reply')
  global.fetch = async () => {
    attempts++
    throw new DOMException('Timed out', 'TimeoutError')
  }
  assert.equal(await ai.generateAIReply('hello', '', [], 'fake', 'http://127.0.0.1:1234'), null)
  assert.equal(attempts, 1, 'never contact an untrusted endpoint')
  assert.equal(await ai.generateAIReply('hello', '', [], 'fake'), null)
  console.log('PASS: send acceptance, ambiguous failures, AI reply and provider restrictions')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
