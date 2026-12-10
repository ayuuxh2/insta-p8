import type { SupabaseClient } from "@supabase/supabase-js"
import { automationPostIds } from "./automation-posts"
import { matchCommentAutomation } from "./automation-matching"
import { commentOwnerToken, isOwnComment, type CommentOwner, type InstagramComment } from "./comment-automation"
import type { Automation } from "./types"

const GRAPH = "https://graph.instagram.com/v24.0"
const PRIVATE_REPLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const WEBHOOK_WAIT_MS = 2 * 60 * 1000
const PAGE_SIZE = 50

type GraphPage<T> = { data: T[]; cursor: string | null }

async function graphPage<T>(token: string, path: string, fields: string, limit: number, after?: string): Promise<GraphPage<T>> {
  const url = new URL(`${GRAPH}/${path}`)
  url.searchParams.set("fields", fields)
  url.searchParams.set("limit", String(limit))
  if (after) url.searchParams.set("after", after)
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || body?.error || !Array.isArray(body?.data)) {
    throw new Error(`Instagram could not load ${path.split("/").at(-1)} (${body?.error?.code || response.status}).`)
  }
  const next = body.paging?.next
  const cursor = next ? body.paging.cursors?.after || new URL(next).searchParams.get("after") : null
  if (next && !cursor) throw new Error("Instagram did not provide a pagination cursor.")
  return { data: body.data as T[], cursor: cursor as string | null }
}

export async function getCommentAutomations(db: SupabaseClient, ownerId: string) {
  const { data, error } = await db.from("automations").select("*")
    .eq("user_id", ownerId).eq("trigger_source", "comment").eq("is_active", true)
    .order("created_at", { ascending: false })
  if (error) throw error
  return (data || []) as Automation[]
}

export async function getRecoveryPosts(owner: CommentOwner, rules: Automation[]) {
  const token = commentOwnerToken(owner)
  if (!token) return []
  const keywordRules = rules.filter((rule) => rule.trigger_type === "keyword")
  const ids = new Set(keywordRules.flatMap((rule) => automationPostIds(rule.specific_media_id)))
  if (keywordRules.some((rule) => !automationPostIds(rule.specific_media_id).length)) {
    const page = await graphPage<{ id: string }>(token, "me/media", "id", 12)
    for (const post of page.data) if (/^\d{1,32}$/.test(post.id)) ids.add(post.id)
  }
  return [...ids]
}

export async function findRecoveryComments(
  owner: CommentOwner, rules: Automation[], postId: string, options: { historical?: boolean; deadline?: number } = {},
) {
  const token = commentOwnerToken(owner)
  if (!token || !/^\d{1,32}$/.test(postId) || !nowBefore(options.deadline)) return []
  // A rule's media ID is browser input. Verify ownership independently of Graph read access.
  const mediaResponse = await fetch(`${GRAPH}/${postId}?fields=owner`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(5000),
  })
  const media = await mediaResponse.json().catch(() => null)
  if (!mediaResponse.ok || typeof media?.owner?.id !== "string" ||
      ![owner.id, owner.business_account_id].includes(media.owner.id)) return []
  const now = Date.now()
  const comments = new Map<string, { comment: InstagramComment; rule: Automation }>()
  let cursor: string | null = null
  for (let index = 0; index < 4 && nowBefore(options.deadline); index++) {
    const page: GraphPage<InstagramComment> = await graphPage(token, `${encodeURIComponent(postId)}/comments`,
      "id,text,timestamp,username,from,hidden", PAGE_SIZE, cursor || undefined)
    for (const comment of page.data) {
      if (!/^\d{1,32}$/.test(comment.id) || !comment.text || comment.hidden || isOwnComment(owner, comment)) continue
      const time = Date.parse(comment.timestamp || "")
      const age = now - time
      if (!Number.isFinite(age) || age < WEBHOOK_WAIT_MS || age >= PRIVATE_REPLY_WINDOW_MS) continue
      const rule = matchCommentAutomation(rules, postId, comment.text)
      if (rule?.trigger_type !== "keyword" || (!options.historical && time < Date.parse(rule.created_at))) continue
      comments.set(comment.id, { comment, rule })
    }
    cursor = page.cursor
    if (!cursor) break
  }
  return [...comments.values()].sort((a, b) => Date.parse(a.comment.timestamp!) - Date.parse(b.comment.timestamp!))
}

function nowBefore(deadline?: number) {
  return deadline === undefined || Date.now() < deadline
}

export async function alreadyRepliedPublicly(owner: CommentOwner, commentId: string) {
  const token = commentOwnerToken(owner)
  if (!token) throw new Error("Reconnect Instagram")
  let cursor: string | null = null
  for (let index = 0; index < 4; index++) {
    const page: GraphPage<InstagramComment> = await graphPage(token, `${encodeURIComponent(commentId)}/replies`, "id,username,from", PAGE_SIZE, cursor || undefined)
    if (page.data.some((reply) => isOwnComment(owner, reply))) return true
    if (page.data.some((reply) => !reply.from?.id && !reply.from?.username && !reply.username)) {
      throw new Error("Instagram did not identify an existing public reply's author.")
    }
    cursor = page.cursor
    if (!cursor) return false
  }
  throw new Error("Could not verify the comment's existing public replies.")
}
