import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId")

    if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 })

    const supabase = await getSupabaseServerClient()

    const { data: user, error: userError } = await supabase
      .from("users")
      .select("access_token")
      .eq("id", userId)
      .single()

    if (userError || !user?.access_token) {
      return NextResponse.json({ error: "Instagram not connected" }, { status: 401 })
    }

    const url = new URL("https://graph.instagram.com/me/media")
    url.searchParams.set("fields", "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp")
    url.searchParams.set("limit", "24")
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${user.access_token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    const data = await res.json().catch(() => null)

    if (!res.ok || data?.error || !Array.isArray(data?.data)) {
      console.error("[Instagram media] Graph API error", { status: res.status, code: data?.error?.code })
      if (data?.error?.code === 190) {
        return NextResponse.json({ error: "Session expired. Please reconnect Instagram." }, { status: 401 })
      }
      return NextResponse.json({ error: data?.error?.message || "Unable to fetch Instagram media" }, { status: 502 })
    }

    // Keep posts without thumbnails selectable.
    const normalized = data.data.map((media: any) => ({
      ...media,
      image_url: media.thumbnail_url || media.media_url || null,
    }))

    return NextResponse.json({ data: normalized })
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return NextResponse.json({ error: "Instagram media request timed out" }, { status: 504 })
    }
    console.error("[v0] Server Error:", error)
    return NextResponse.json({ error: "Server Error" }, { status: 500 })
  }
}
