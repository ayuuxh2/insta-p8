import { type NextRequest, NextResponse } from "next/server"
import { clearInstagramSession, getInstagramAccount } from "@/lib/instagram-session"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  try {
    const account = await getInstagramAccount(request)
    if (!account) return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
    return NextResponse.json({
      userId: account.userId,
      username: account.username,
      profilePic: account.profile_picture_url,
      needsReconnect: !(Date.parse(account.token_expires_at) > Date.now()),
      sendingPaused: account.sending_paused,
    }, { headers: { "Cache-Control": "no-store" } })
  } catch {
    return NextResponse.json({ error: "Unable to verify Instagram session" }, { status: 503 })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const account = await getInstagramAccount(request)
    if (!account) return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
    const body = await request.json().catch(() => null)
    if (typeof body?.sendingPaused !== "boolean") {
      return NextResponse.json({ error: "Choose whether to pause sending" }, { status: 400 })
    }
    const { data, error } = await getSupabaseServerClient().from("users")
      .update({ sending_paused: body.sendingPaused })
      .eq("id", account.userId).eq("connection_id", account.connectionId)
      .select("sending_paused").maybeSingle()
    if (error) throw error
    if (!data) return NextResponse.json({ error: "Reconnect Instagram" }, { status: 401 })
    return NextResponse.json({ sendingPaused: data.sending_paused })
  } catch {
    return NextResponse.json({ error: "Could not update sending status" }, { status: 503 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const account = await getInstagramAccount(request)
    if (!account) return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
    const { error } = await getSupabaseServerClient().from("users")
      .update({ access_token: null, token_expires_at: null, connection_id: null })
      .eq("id", account.userId).eq("connection_id", account.connectionId)
    if (error) throw error
    const response = new NextResponse(null, { status: 204 })
    clearInstagramSession(response)
    return response
  } catch {
    return NextResponse.json({ error: "Could not disconnect Instagram" }, { status: 503 })
  }
}
