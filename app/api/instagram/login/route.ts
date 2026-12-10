import { randomBytes } from "node:crypto"
import { NextResponse } from "next/server"
import { instagramCookieOptions, OAUTH_STATE_COOKIE, OAUTH_STATE_PATH } from "@/lib/instagram-session"

export function GET() {
  const clientId = process.env.INSTAGRAM_APP_ID
  const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI
  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: "Instagram login is unconfigured" }, { status: 503 })
  }
  const state = randomBytes(32).toString("base64url")
  const url = new URL("https://www.instagram.com/oauth/authorize")
  url.search = new URLSearchParams({
    enable_fb_login: "0",
    force_authentication: "1",
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments",
    state,
  }).toString()
  const response = NextResponse.redirect(url)
  response.headers.set("Cache-Control", "no-store")
  response.cookies.set(OAUTH_STATE_COOKIE, state, { ...instagramCookieOptions, path: OAUTH_STATE_PATH, maxAge: 600 })
  return response
}
