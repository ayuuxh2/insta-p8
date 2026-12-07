import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { sendTextDM } from "@/lib/instagram-api"

/**
 * POST /api/instagram/send-message
 * Send a DM reply to an Instagram user
 *
 * Request body:
 * {
 *   "user_id": 123456,
 *   "recipient_id": 789012,
 *   "message": "Your reply text here"
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 })
    }

    const userId = normalizeId(body.user_id)
    const recipientId = normalizeId(body.recipient_id)
    const message = typeof body.message === "string" ? body.message : ""

    if (!userId || !recipientId || !message.trim()) {
      return NextResponse.json({ error: "Missing required fields: user_id, recipient_id, message" }, { status: 400 })
    }

    const supabase = await getSupabaseServerClient()

    // Get user's access token
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("access_token, username")
      .eq("id", userId)
      .single()

    if (userError || !user) {
      console.error("[v0] Failed to get user:", userError)
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    if (!user.access_token) {
      return NextResponse.json({ error: "Instagram not connected" }, { status: 401 })
    }

    const result = await sendTextDM(user.access_token, { id: recipientId }, message)
    if (!result.ok) {
      if (result.error?.name === "TimeoutError") {
        return NextResponse.json({ error: "Instagram API request timed out" }, { status: 504 })
      }
      return NextResponse.json(
        { error: result.error?.message || "Failed to send message" },
        { status: 400 },
      )
    }

    // Store the sent message in database
    const { data: conversation } = await supabase
      .from("conversations")
      .select("id")
      .eq("user_id", userId)
      .eq("recipient_id", recipientId)
      .maybeSingle()

    if (conversation && result.id) {
      const { error } = await supabase.from("messages").insert({
        id: result.id,
        conversation_id: conversation.id,
        user_id: userId,
        sender_id: userId,
        sender_username: user.username,
        content: message,
        is_from_instagram: false,
      })
      if (error) console.error("[Instagram send-message] Failed to save sent message", error.code)
    }

    return NextResponse.json({
      success: true,
      message_id: result.id,
    })
  } catch (error) {
    console.error("[v0] Send message error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

function normalizeId(value: unknown): string {
  if (typeof value === "string") return value.trim()
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : ""
}
