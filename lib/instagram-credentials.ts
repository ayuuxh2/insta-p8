import "server-only"
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

function tokenKey() {
  const key = process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY
  if (!key || !/^[0-9a-f]{64}$/i.test(key)) throw new Error("Instagram token encryption is unconfigured")
  return Buffer.from(key, "hex")
}

function tokenContext(ownerId: string, connectionId: string) {
  return Buffer.from(`instap8:instagram-token:v1:${ownerId}:${connectionId}`)
}

export function encryptInstagramToken(token: string, ownerId: string, connectionId: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv)
  cipher.setAAD(tokenContext(ownerId, connectionId))
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()])
  return ["v1", iv, cipher.getAuthTag(), encrypted].map((part) => typeof part === "string" ? part : part.toString("base64url")).join(".")
}

export function decryptInstagramToken(stored: string | null, ownerId: string, connectionId: string | null) {
  if (!connectionId || !stored || !/^v1\.[\w-]{16}\.[\w-]{22}\.[\w-]+$/.test(stored)) return null
  try {
    const [, iv, tag, encrypted] = stored.split(".").map((part) => Buffer.from(part, "base64url"))
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), iv)
    decipher.setAAD(tokenContext(ownerId, connectionId))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}
