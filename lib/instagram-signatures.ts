import { createHmac, timingSafeEqual } from "node:crypto"

function matchesMetaSignature(body: string | Buffer, signature: Buffer) {
  return [process.env.INSTAGRAM_APP_SECRET, process.env.META_APP_SECRET].some((secret) => {
    if (!secret) return false
    const expected = createHmac("sha256", secret).update(body).digest()
    return signature.length === expected.length && timingSafeEqual(signature, expected)
  })
}

export function verifyInstagramWebhook(body: Buffer, header: string | null) {
  return Boolean(header && /^sha256=[a-f0-9]{64}$/.test(header) &&
    matchesMetaSignature(body, Buffer.from(header.slice(7), "hex")))
}

export function readMetaSignedRequest(value: unknown) {
  if (typeof value !== "string" || value.length > 8192 || !/^[\w-]{43}\.[\w-]+$/.test(value)) return null
  const [signature, payload] = value.split(".")
  if (!matchesMetaSignature(payload, Buffer.from(signature, "base64url"))) return null
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
    const age = Date.now() / 1000 - data.issued_at
    if (data.algorithm !== "HMAC-SHA256" || !Number.isInteger(data.issued_at) || age < -300 || age > 86400) return null
    return data
  } catch {
    return null
  }
}
