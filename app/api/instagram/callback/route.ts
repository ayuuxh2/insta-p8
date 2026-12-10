import { randomUUID, timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { encryptInstagramToken } from "@/lib/instagram-credentials"
import { instagramCookieOptions, isInstagramId, OAUTH_STATE_COOKIE, OAUTH_STATE_PATH, setInstagramSession } from "@/lib/instagram-session"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  const clientId = process.env.INSTAGRAM_APP_ID
  const clientSecret = process.env.INSTAGRAM_APP_SECRET
  const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI
  if (!clientId || !clientSecret || !redirectUri) {
    return NextResponse.json({ error: "Instagram login is unconfigured" }, { status: 503 })
  }

  function redirect(path: string) {
    const response = NextResponse.redirect(new URL(path, redirectUri), 303)
    response.headers.set("Cache-Control", "no-store")
    response.headers.set("Referrer-Policy", "no-referrer")
    response.cookies.set(OAUTH_STATE_COOKIE, "", { ...instagramCookieOptions, path: OAUTH_STATE_PATH, maxAge: 0 })
    return response
  }

  const params = request.nextUrl.searchParams
  const code = params.get("code")
  const state = params.get("state")
  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value
  if (!code || params.has("error") || !state || !expectedState ||
      !/^[\w-]{43}$/.test(state) || !/^[\w-]{43}$/.test(expectedState) ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))) {
    return redirect("/?instagram=retry")
  }

  try {
    const tokenResponse = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    })
    if (!tokenResponse.ok) return redirect("/?instagram=retry")
    // The token endpoint can return a numeric ID larger than JS's safe integer range.
    const tokenData = JSON.parse(await tokenResponse.text(), (key, value, context?: { source?: string }) =>
      key === "user_id" && typeof value === "number"
        ? context?.source ?? (Number.isSafeInteger(value) ? String(value) : null)
        : value)
    const { access_token: token, user_id: ownerId } = tokenData
    if (typeof token !== "string" || !token || !isInstagramId(ownerId)) return redirect("/?instagram=retry")
    const expiresIn = Number(tokenData.expires_in)
    const expiresAt = new Date(Date.now() + 1000 * (expiresIn > 0 && expiresIn <= 3600 ? expiresIn : 3600))

    const profileResponse = await fetch("https://graph.instagram.com/v24.0/me?fields=user_id,username,profile_picture_url", {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    })
    const profile = await profileResponse.json()
    if (!profileResponse.ok || !isInstagramId(profile.user_id) || typeof profile.username !== "string" || !profile.username) {
      return redirect("/?instagram=retry")
    }

    const connectionId = randomUUID()
    const { error } = await getSupabaseServerClient().from("users").upsert([{
      id: ownerId,
      username: profile.username,
      profile_picture_url: typeof profile.profile_picture_url === "string" ? profile.profile_picture_url : null,
      business_account_id: profile.user_id,
      page_id: profile.user_id,
      connection_id: connectionId,
      access_token: encryptInstagramToken(token, ownerId, connectionId),
      token_expires_at: expiresAt.toISOString(),
      updated_at: new Date().toISOString(),
    }], { onConflict: "id", defaultToNull: false })
    if (error) throw error

    const response = redirect("/dashboard")
    setInstagramSession(response, ownerId, connectionId)
    return response
  } catch {
    console.error("[instagram] Login could not complete")
    return redirect("/?instagram=retry")
  }
}
