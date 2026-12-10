import { createHash } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { parseContent } from "./automation-matching"
import { sendAutomationResponse, sendFollowGate, verifyFollowStatus } from "./automation-response"
import { replyToComment, type SendResult } from "./instagram-api"
import { decryptInstagramToken } from "./instagram-credentials"
import type { Automation } from "./types"

export type CommentOwner = {
  id: string
  business_account_id?: string
  page_id?: string
  username: string
  connection_id: string
  access_token: string | null
  token_expires_at: string
  sending_paused: boolean
}
export type InstagramComment = { id: string; text: string; timestamp?: string; username?: string; from?: { id?: string; username?: string }; hidden?: boolean }
export const COMMENT_OWNER_FIELDS = "id:id::text,business_account_id:business_account_id::text,page_id,username,access_token,connection_id,token_expires_at,sending_paused"
type ReplyAction = "private" | "public"
type DeliveryState = "sending" | "sent" | "rejected" | "uncertain" | "rate_limited"

export function commentOwnerToken(owner: CommentOwner) {
  return Date.parse(owner.token_expires_at) > Date.now()
    ? decryptInstagramToken(owner.access_token, owner.id, owner.connection_id)
    : null
}

export function isOwnComment(owner: CommentOwner, comment: InstagramComment) {
  const authorId = comment.from?.id
  return (!!authorId && [owner.id, owner.business_account_id, owner.page_id].includes(authorId)) ||
    (comment.from?.username || comment.username)?.toLowerCase() === owner.username.toLowerCase()
}

function deliveryId(ownerId: string, commentId: string, action: ReplyAction) {
  // webhook_events already has a unique UUID key and service-only access.
  const hash = createHash("sha256").update(`instagram-comment:${ownerId}:${commentId}:${action}`).digest("hex")
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`
}

export async function getCommentDeliveries(db: SupabaseClient, ownerId: string, commentIds: string[]) {
  const deliveries = new Map<string, { private?: DeliveryState; public?: DeliveryState }>()
  for (let start = 0; start < commentIds.length; start += 40) {
    const ids = commentIds.slice(start, start + 40).flatMap((id) => [deliveryId(ownerId, id, "private"), deliveryId(ownerId, id, "public")])
    const { data, error } = await db.from("webhook_events").select("data").eq("user_id", ownerId).in("id", ids)
    if (error) throw error
    for (const { data: event } of data || []) {
      const record = deliveries.get(event.comment_id) || {}
      if (event.action === "private" || event.action === "public") record[event.action as ReplyAction] = event.state
      deliveries.set(event.comment_id, record)
    }
  }
  return deliveries
}

async function deliverOnce(
  db: SupabaseClient, ownerId: string, ruleId: string, commentId: string, action: ReplyAction, send: () => Promise<SendResult>,
): Promise<DeliveryState> {
  const id = deliveryId(ownerId, commentId, action)
  const event = { comment_id: commentId, rule_id: ruleId, action }
  const { error: claimError } = await db.from("webhook_events").insert({
    id, event_type: "instagram_comment_delivery", user_id: ownerId, data: { ...event, state: "sending" },
  })
  if (claimError?.code === "23505") {
    const { data, error } = await db.from("webhook_events").select("data").eq("id", id).eq("user_id", ownerId).single()
    if (error) throw error
    return data?.data?.state || "sending"
  }
  if (claimError) throw claimError

  const result = await send()
  const code = result.error?.code
  const state = result.ok ? "sent" : result.reason === "limited" ? "rate_limited"
    : result.reason === "uncertain" ? "uncertain" : "rejected"
  // Keep terminal claims so webhook replays and the sweep share the same retry budget.
  const { error } = await db.from("webhook_events").update({ data: { ...event, state, code } }).eq("id", id).eq("user_id", ownerId)
  if (error) throw error
  return state
}

const DEFAULT_PUBLIC_REPLIES = ["Check your DMs! 📥", "Sent! 🔥", "Check inbox! ✨"]

export async function deliverCommentAutomation(
  db: SupabaseClient,
  owner: CommentOwner,
  rule: Automation,
  comment: InstagramComment,
  options: { privateOnly?: boolean; alreadyPublic?: () => Promise<boolean>; recovering?: boolean } = {},
) {
  const token = commentOwnerToken(owner)
  if (!token || owner.sending_paused) return { private: "rejected" as const }
  const sender = { ownerId: owner.id, connectionId: owner.connection_id, ruleId: rule.id }
  const content = parseContent(rule.response_content)
  const replyMode = content.reply_mode || "both"
  const result: { private?: DeliveryState; public?: DeliveryState } = {}
  if (replyMode !== "public_only") {
    result.private = await deliverOnce(db, owner.id, rule.id, comment.id, "private", async () => {
      const recipient = { comment_id: comment.id }
      if (content.check_follow === true) {
        const follow = comment.from?.id && await verifyFollowStatus(comment.from.id, token)
        if (!follow || follow.follows === false || follow.error === "auth") {
          return sendFollowGate(sender, recipient, content, { username: owner.username, ruleId: rule.id })
        }
      }
      return sendAutomationResponse(sender, recipient, content, { skipTyping: true, skipDelay: options.recovering })
    })
  }
  if (!options.privateOnly && replyMode !== "dm_only" && (replyMode === "public_only" || result.private === "sent")) {
    const alreadyPublic = await options.alreadyPublic?.()
    result.public = await deliverOnce(db, owner.id, rule.id, comment.id, "public", async () => {
      if (alreadyPublic) return { ok: true }
      const customReplies = Array.isArray(content.public_replies)
        ? content.public_replies.filter((reply) => typeof reply === "string" && reply.trim()) : []
      const replies = customReplies.length ? customReplies : DEFAULT_PUBLIC_REPLIES
      const defaultReply = replyMode === "public_only" && !customReplies.length ? "Thanks for commenting!" : null
      return replyToComment(sender, comment.id, defaultReply || replies[Math.floor(Math.random() * replies.length)])
    })
  }
  return result
}
