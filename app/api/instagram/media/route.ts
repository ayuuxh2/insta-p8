import { type NextRequest, NextResponse } from "next/server"
import { getInstagramAccount } from "@/lib/instagram-session"
import { decryptInstagramToken } from "@/lib/instagram-credentials"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  try {
    const account = await getInstagramAccount(request)
    if (!account || request.nextUrl.searchParams.get("userId") !== account.userId) {
      return NextResponse.json({ error: "Reconnect Instagram" }, { status: 401 })
    }

    const db = getSupabaseServerClient()
    const { data, error } = await db.from("users").select("access_token,token_expires_at")
      .eq("id", account.userId).eq("connection_id", account.connectionId).maybeSingle()
    if (error) throw error
    const token = data && Date.parse(data.token_expires_at) > Date.now()
      ? decryptInstagramToken(data.access_token, account.userId, account.connectionId) : null
    if (!token) return NextResponse.json({ error: "Reconnect Instagram to load media" }, { status: 401 })

    const url = new URL("https://graph.instagram.com/v24.0/me/media")
    url.searchParams.set("fields", "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp")
    url.searchParams.set("limit", "24")
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
    const result = await response.json().catch(() => null)
    if (result?.error?.code === 190) {
      await db.from("users").update({ token_expires_at: new Date().toISOString() })
        .eq("id", account.userId).eq("connection_id", account.connectionId)
      return NextResponse.json({ error: "Reconnect Instagram to load media" }, { status: 401 })
    }
    if (!response.ok || result?.error || !Array.isArray(result?.data)) {
      return NextResponse.json({ error: "Unable to fetch Instagram media" }, { status: 502 })
    }

    return NextResponse.json({ data: result.data.map((media: { media_url?: string; thumbnail_url?: string }) => ({
      ...media, image_url: media.thumbnail_url || media.media_url || null,
    })) })
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return NextResponse.json({ error: "Instagram media request timed out" }, { status: 504 })
    }
    return NextResponse.json({ error: "Unable to fetch Instagram media" }, { status: 502 })
  }
}
