import { buildFollowGateCard, sendButtonDM, sendCardDM, sendMediaDM, sendSenderAction, sendTextDM, sleep, type InstagramSender, type SendResult } from "./instagram-api"
import type { ResponseContent } from "./types"

export async function sendFollowGate(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  content: ResponseContent,
  params: Parameters<typeof buildFollowGateCard>[0],
  isRetry = false,
) {
  const customText = isRetry ? content.not_follow_text : content.gate_text
  const text = typeof customText === "string"
    ? customText.trim().replaceAll("{username}", () => params.username)
    : ""
  const card = buildFollowGateCard({
    ...params,
    buttonLabel: typeof content.gate_button_label === "string" ? content.gate_button_label : undefined,
    linkLabel: typeof content.gate_link_label === "string" ? content.gate_link_label : undefined,
    showLink: content.gate_show_follow_link,
  })
  if (text) {
    const result = await sendButtonDM(sender, recipient, text, card.buttons)
    // A rejected template can fall back to the generic card without resending an accepted DM.
    if (result.ok || result.error?.code !== 100) return result
    card.subtitle = text.slice(0, 80)
  }
  return sendCardDM(sender, recipient, card)
}

// ============================================================
// Unified response sender — handles text, card, media, quick
// replies, typing indicators, and human-like delays.
// ============================================================
export async function sendAutomationResponse(
  sender: InstagramSender,
  recipient: { id?: string; comment_id?: string },
  content: any,
  opts: { skipTyping?: boolean; skipDelay?: boolean } = {},
): Promise<SendResult> {
  const delaySeconds = Number(content.delay_seconds) || 0
  const useTyping = content.typing_indicator === true && recipient.id && !opts.skipTyping

  if (useTyping) await sendSenderAction(sender, recipient.id!, "typing_on")
  if (delaySeconds > 0 && !opts.skipDelay) await sleep(delaySeconds * 1000)

  const quickReplies = Array.isArray(content.quick_replies)
    ? content.quick_replies
        .filter((q: any) => q?.title)
        .map((q: any) => ({ title: q.title, payload: q.payload || `QR_${q.title.toUpperCase().replace(/\s+/g, "_")}` }))
    : undefined

  let result
  if (content.media?.url) {
    result = await sendMediaDM(sender, recipient, content.media.type || "image", content.media.url)
    if (result.ok && content.message && recipient.id) {
      result = await sendTextDM(sender, recipient, content.message, quickReplies)
    }
  } else if (typeof content.text_buttons?.text === "string") {
    const { text, buttons } = content.text_buttons
    result = Array.isArray(buttons) && buttons.length
      ? await sendButtonDM(sender, recipient, text, buttons)
      : await sendTextDM(sender, recipient, text)
  } else if (content.card) {
    result = await sendCardDM(sender, recipient, content.card)
  } else if (content.message) {
    result = await sendTextDM(sender, recipient, content.message, quickReplies)
  } else {
    result = { ok: false, reason: "rejected" } satisfies SendResult
  }

  if (useTyping) await sendSenderAction(sender, recipient.id!, "typing_off")
  return result
}

// ============================================================
// Instagram API Helper: Verifies actual follow status
// API: GET https://graph.instagram.com/v21.0/{recipientId}?fields=is_user_follow_business
// Returns:
//   { follows: true, error: undefined }  → confirmed following
//   { follows: false, error: undefined } → confirmed NOT following
//   { follows: null, error: 'auth' } → auth/permission failure (401, 403) — fail CLOSED
//   { follows: null, error: 'transient' } → transient failure (5xx, timeout) — fail OPEN
// ============================================================
export async function verifyFollowStatus(igScopedId: string, pageAccessToken: string): Promise<{ follows: boolean | null; error?: 'auth' | 'transient' }> {
  try {
    const url = new URL(`https://graph.instagram.com/v21.0/${encodeURIComponent(igScopedId)}`)
    url.searchParams.set("fields", "is_user_follow_business")
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${pageAccessToken}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || data?.error) {
      const code = data?.error?.code
      console.warn("[webhook] Follow status check failed", { status: response.status, code })
      const isAuthError = response.status === 401 || response.status === 403 || [10, 190, 200].includes(code)
      return { follows: null, error: isAuthError ? 'auth' : 'transient' }
    }
    if (typeof data?.is_user_follow_business !== "boolean") {
      return { follows: null, error: 'auth' }
    }
    return { follows: data.is_user_follow_business }
  } catch {
    console.warn("[webhook] Follow status request failed")
    return { follows: null, error: 'transient' }
  }
}
