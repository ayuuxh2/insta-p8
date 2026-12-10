import { decryptInstagramToken } from "./instagram-credentials"
import { getSupabaseAdmin } from "./supabase-admin"

const GRAPH = "https://graph.instagram.com/v24.0"

export interface InstagramSender {
  ownerId: string
  connectionId: string
  ruleId?: string
}

export interface IGButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface IGCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: IGButton[]
}

export interface QuickReply {
  title: string
  payload: string
}

export interface SendResult {
  ok: boolean
  id?: string
  status?: number
  error?: { code?: number }
  reason?: "reconnect" | "paused" | "limited" | "inactive" | "unavailable" | "rejected" | "uncertain"
}

async function post(path: string, sender: InstagramSender, body: unknown): Promise<SendResult> {
  const db = getSupabaseAdmin()
  const payload = JSON.stringify(body)
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await db.rpc("reserve_instagram_send", {
      p_owner_id: sender.ownerId, p_connection_id: sender.connectionId, p_rule_id: sender.ruleId ?? null,
    }).single<{ status: "allowed" | "reconnect" | "paused" | "limited" | "inactive"; credential: string | null }>()
    if (error || !data) return { ok: false, reason: "unavailable" }
    if (data.status !== "allowed") return { ok: false, reason: data.status }
    const token = decryptInstagramToken(data.credential, sender.ownerId, sender.connectionId)
    if (!token) return { ok: false, reason: "reconnect" }

    let response: Response
    let json
    try {
      response = await fetch(`${GRAPH}/${path}`, {
        method: "POST",
        signal: AbortSignal.timeout(8_000),
        redirect: "error",
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: payload,
      })
      json = await response.json()
    } catch {
      return { ok: false, reason: "uncertain" }
    }
    if (response.ok && json && !json.error) {
      const id = json.message_id || json.id
      if (id || (body && typeof body === "object" && "sender_action" in body)) return { ok: true, id }
      return { ok: false, reason: "uncertain" }
    }
    const code = typeof json?.error?.code === "number" ? json.error.code : undefined
    if (code === 190 && response.status < 500) {
      await db.from("users").update({ token_expires_at: new Date().toISOString() })
        .eq("id", sender.ownerId).eq("connection_id", sender.connectionId)
      return { ok: false, reason: "reconnect" }
    }
    // A structured Meta rate-limit rejection is safe to retry. Timeouts, unparseable
    // responses and upstream errors can follow an accepted send and are terminal.
    if (!response.ok && response.status < 500 && code !== undefined && [4, 17, 32, 613].includes(code)) {
      if (attempt === 0) {
        await sleep(1000)
        continue
      }
      return { ok: false, reason: "limited", status: response.status }
    }
    return response.status >= 500 || response.ok
      ? { ok: false, reason: "uncertain", status: response.status }
      : { ok: false, reason: "rejected", status: response.status, error: { code } }
  }
  return { ok: false, reason: "limited" }
}

export function buildCardAttachment(card: IGCard) {
  const buttons = (card.buttons || [])
    .filter((b) => b.title)
    .map((b) => ({
      type: b.type,
      title: b.title,
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  const element: any = { title: card.title, buttons }
  if (card.subtitle) element.subtitle = card.subtitle
  if (card.image_url?.startsWith("http")) element.image_url = card.image_url
  return {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements: [element] },
    },
  }
}

/** Build the follower gate shared by comment, story, and DM automations. */
export function buildFollowGateCard(params: {
  username: string
  ruleId: string
  title?: string
  subtitle?: string
  buttonLabel?: string
  linkLabel?: string
  showLink?: boolean
}): IGCard {
  const buttons: IGButton[] = []
  if (params.showLink !== false) {
    buttons.push({
      type: "web_url",
      url: `https://instagram.com/${params.username}`,
      title: params.linkLabel?.trim().slice(0, 20) || "Follow",
    })
  }
  buttons.push({
    type: "postback",
    title: params.buttonLabel?.trim().slice(0, 20) || "I Followed! ✅",
    payload: `UNLOCK_CONTENT_${params.ruleId}`,
  })
  return {
    title: params.title ?? "Before you lose me",
    subtitle: params.subtitle ?? `Follow @${params.username} to unlock this content!`,
    buttons,
  }
}

export async function sendTextDM(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
): Promise<SendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return post("me/messages", sender, { recipient, message })
}

export function sendAttachmentDM(sender: InstagramSender, recipientId: string, attachment: object) {
  return post("me/messages", sender, { recipient: { id: recipientId }, message: { attachment } })
}

export async function sendCardDM(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  card: IGCard,
): Promise<SendResult> {
  return post("me/messages", sender, { recipient, message: buildCardAttachment(card) })
}

export async function sendButtonDM(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  text: string,
  buttons: IGButton[],
): Promise<SendResult> {
  const templateButtons = buttons.flatMap<IGButton>((button) => {
    const title = typeof button?.title === "string" ? button.title.trim().slice(0, 20) : ""
    if (!title) return []
    if (button.type === "web_url" && typeof button.url === "string" && URL.canParse(button.url)) {
      const url = new URL(button.url)
      if (url.protocol === "https:" || url.protocol === "http:") {
        return [{ type: button.type, title, url: url.href }]
      }
    }
    if (button.type === "postback" && typeof button.payload === "string" && button.payload.trim()) {
      return [{ type: button.type, title, payload: button.payload.trim().slice(0, 1000) }]
    }
    return []
  }).slice(0, 3)

  if (!text.trim() || !templateButtons.length || (!recipient.id && !recipient.comment_id)) {
    return { ok: false, reason: "rejected" }
  }

  return post("me/messages", sender, {
    recipient,
    message: {
      attachment: {
        type: "template",
        payload: { template_type: "button", text: text.slice(0, 640), buttons: templateButtons },
      },
    },
  })
}

export async function sendMediaDM(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  mediaType: "image" | "video" | "audio",
  url: string,
): Promise<SendResult> {
  return post("me/messages", sender, {
    recipient,
    message: { attachment: { type: mediaType, payload: { url } } },
  })
}

export async function sendSenderAction(
  sender: InstagramSender,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
): Promise<SendResult> {
  return post("me/messages", sender, { recipient: { id: recipientId }, sender_action: action })
}

export async function sendMessageReaction(
  sender: InstagramSender,
  recipientId: string,
  messageId: string,
  reaction = "love",
): Promise<SendResult> {
  return post("me/messages", sender, {
    recipient: { id: recipientId },
    sender_action: "react",
    payload: { message_id: messageId, reaction },
  })
}

export async function replyToComment(sender: InstagramSender, commentId: string, message: string): Promise<SendResult> {
  return post(`${encodeURIComponent(commentId)}/replies`, sender, { message })
}

export async function fetchProfile(token: string, igUserId: string): Promise<{ username?: string; name?: string } | null> {
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(igUserId)}?fields=username,name`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000), redirect: "error", cache: "no-store",
    })
    const json = await res.json()
    if (!res.ok || json.error) return null
    return json
  } catch {
    return null
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
