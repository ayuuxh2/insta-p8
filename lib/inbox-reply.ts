import { type NextRequest, NextResponse } from "next/server"
import { sendAttachmentDM, sendTextDM, type SendResult } from "./instagram-api"
import { getInstagramAccount, isInstagramId } from "./instagram-session"
import { getSupabaseServerClient } from "./supabase-server"

function sendError(result: SendResult) {
  switch (result.reason) {
    case "reconnect": return NextResponse.json({ error: "Reconnect Instagram to send replies." }, { status: 401 })
    case "paused": return NextResponse.json({ error: "Sending is paused. Resume it in Settings." }, { status: 409 })
    case "limited": return NextResponse.json({ error: "Instagram sending limit reached. Try later." }, { status: 429 })
    case "uncertain": return NextResponse.json({ error: "Instagram did not confirm the reply. Check the recipient conversation before sending again." }, { status: 409 })
    default: return NextResponse.json({ error: "Unable to send the Instagram reply." }, { status: 502 })
  }
}

export async function sendInboxReply(request: NextRequest, legacy = false) {
  try {
    const account = await getInstagramAccount(request)
    if (!account) return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
    const body = await request.json().catch(() => null)
    const claimedOwner = legacy ? normalizeId(body?.user_id) : body?.userId
    if (claimedOwner !== account.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const recipientId = normalizeId(legacy ? body?.recipient_id : body?.recipientId)
    const message = typeof body?.message === "string" ? body.message : ""
    const attachment = legacy ? null : body?.attachment
    if (!recipientId || (!message.trim() && (!attachment || typeof attachment !== "object" || Array.isArray(attachment)))) {
      return NextResponse.json({ error: "Choose a recipient and enter a reply." }, { status: 400 })
    }

    const db = getSupabaseServerClient()
    const { data: conversation, error } = await db.from("conversations").select("id")
      .eq("user_id", account.userId).eq("recipient_id", recipientId).maybeSingle()
    if (error) throw error
    if (!conversation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 })

    const sender = { ownerId: account.userId, connectionId: account.connectionId }
    const result = message.trim()
      ? await sendTextDM(sender, { id: recipientId }, message)
      : await sendAttachmentDM(sender, recipientId, attachment)
    if (!result.ok) return sendError(result)

    const timestamp = new Date().toISOString()
    const [saved, updated] = await Promise.all([
      db.from("messages").insert({
        id: `ig_out:${account.userId}:${result.id}`,
        conversation_id: conversation.id,
        user_id: account.userId,
        sender_id: account.business_account_id || account.userId,
        sender_username: account.username,
        content: message.trim() ? message : "[Attachment]",
        is_from_instagram: false,
        created_at: timestamp,
      }),
      db.from("conversations").update({ last_message_at: timestamp })
        .eq("id", conversation.id).eq("user_id", account.userId),
    ])
    if (saved.error || updated.error) console.error("[inbox] Meta accepted the reply but its inbox record could not be updated")
    return NextResponse.json(legacy
      ? { success: true, message_id: result.id }
      : { success: true, data: { message_id: result.id } })
  } catch {
    return NextResponse.json({ error: "Could not complete the reply. Check the recipient conversation before sending again." }, { status: 502 })
  }
}

function normalizeId(value: unknown) {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value
  return isInstagramId(id) ? id : null
}
