import { createHmac, timingSafeEqual } from "node:crypto"
import type { NextRequest, NextResponse } from "next/server"

const SESSION_COOKIE = "insta_session"

function sign(payload: string) {
  const secret = process.env.INSTAGRAM_APP_SECRET || (process.env.NODE_ENV !== "production" && process.env.SUPABASE_SERVICE_ROLE_KEY)
  return secret && createHmac("sha256", secret).update(`instap8-session:${payload}`).digest()
}

export function setInstagramSession(response: NextResponse, userId: string, maxAge: number) {
  const payload = Buffer.from(JSON.stringify({ userId, expiresAt: Date.now() + maxAge * 1000 })).toString("base64url")
  const signature = sign(payload)
  if (!signature) return

  response.cookies.set(SESSION_COOKIE, `${payload}.${signature.toString("base64url")}`, {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge,
  })
}

export function clearInstagramSession(response: NextResponse) {
  response.cookies.delete(SESSION_COOKIE)
}

export function getInstagramSession(request: NextRequest): string | null {
  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (!token || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null

  const [payload, signature] = token.split(".")
  const expected = sign(payload)
  const received = Buffer.from(signature, "base64url")
  if (!expected || received.length !== expected.length || !timingSafeEqual(received, expected)) return null

  try {
    const { userId, expiresAt } = JSON.parse(Buffer.from(payload, "base64url").toString())
    return typeof userId === "string" && typeof expiresAt === "number" && expiresAt > Date.now() ? userId : null
  } catch {
    return null
  }
}
