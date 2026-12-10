import { createHmac, timingSafeEqual } from "node:crypto"
import type { NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "./supabase-server"

const SESSION_COOKIE = "insta_session_v2"
export const OAUTH_STATE_COOKIE = "insta_oauth_state"
export const OAUTH_STATE_PATH = "/api/instagram/callback"
export const instagramCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
}

function sign(payload: string) {
  const secret = process.env.INSTAGRAM_APP_SECRET
  return secret && createHmac("sha256", secret).update(`instap8-session:${payload}`).digest()
}

export function setInstagramSession(response: NextResponse, userId: string, connectionId: string) {
  const maxAge = 7 * 24 * 60 * 60
  const payload = Buffer.from(JSON.stringify({ userId, connectionId, expiresAt: Date.now() + maxAge * 1000 })).toString("base64url")
  const signature = sign(payload)
  if (!signature) throw new Error("Instagram sessions are unconfigured")

  response.cookies.set(SESSION_COOKIE, `${payload}.${signature.toString("base64url")}`, {
    ...instagramCookieOptions, path: "/", maxAge,
  })
}

export function clearInstagramSession(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", { ...instagramCookieOptions, path: "/", maxAge: 0 })
  response.cookies.delete("insta_session")
}

export function isInstagramSameOrigin(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site")
  const origin = request.headers.get("origin")
  const appOrigin = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI
    ? new URL(process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI).origin
    : request.nextUrl.origin
  return (!site || site === "same-origin" || site === "none") && (!origin || origin === appOrigin)
}

function readSession(request: NextRequest) {
  if (!["GET", "HEAD"].includes(request.method) && !isInstagramSameOrigin(request)) return null
  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (!token || !/^[\w-]{1,300}\.[\w-]{43}$/.test(token)) return null

  const [payload, signature] = token.split(".")
  const expected = sign(payload)
  const received = Buffer.from(signature, "base64url")
  if (!expected || received.length !== expected.length || !timingSafeEqual(received, expected)) return null

  try {
    const { userId, connectionId, expiresAt } = JSON.parse(Buffer.from(payload, "base64url").toString())
    if (!isInstagramId(userId) || typeof connectionId !== "string" || !/^[a-f0-9-]{36}$/.test(connectionId)
      || typeof expiresAt !== "number" || expiresAt <= Date.now()) return null
    return { userId, connectionId }
  } catch {
    return null
  }
}

export function isInstagramId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value)
}

export async function getInstagramAccount(request: NextRequest) {
  const session = readSession(request)
  if (!session) return null
  const { data, error } = await getSupabaseServerClient().from("users")
    .select("username,profile_picture_url,token_expires_at,sending_paused,business_account_id:business_account_id::text")
    .eq("id", session.userId).eq("connection_id", session.connectionId).maybeSingle()
  if (error) throw new Error("Could not verify Instagram session")
  return data ? { ...data, ...session } : null
}

export async function getInstagramSession(request: NextRequest) {
  return (await getInstagramAccount(request))?.userId ?? null
}
