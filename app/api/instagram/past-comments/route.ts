import { type NextRequest, NextResponse } from "next/server"
import { automationPostIds } from "@/lib/automation-posts"
import { parseContent } from "@/lib/automation-matching"
import { COMMENT_OWNER_FIELDS, commentOwnerToken, deliverCommentAutomation, getCommentDeliveries } from "@/lib/comment-automation"
import { findRecoveryComments, getCommentAutomations } from "@/lib/comment-recovery"
import { getInstagramSession } from "@/lib/instagram-session"
import { getSupabaseServerClient } from "@/lib/supabase-server"

async function loadComments(userId: string, ruleId: unknown, postId: unknown) {
  if (typeof ruleId !== "string" || typeof postId !== "string" || !/^\d{1,32}$/.test(postId)) return null
  const db = await getSupabaseServerClient()
  const rules = await getCommentAutomations(db, userId)
  const rule = rules.find((rule) => rule.id === ruleId && rule.trigger_type === "keyword" && automationPostIds(rule.specific_media_id).includes(postId))
  if (!rule || parseContent(rule.response_content).reply_mode === "public_only") return null
  const { data: owner, error } = await db.from("users").select(COMMENT_OWNER_FIELDS).eq("id", userId).single()
  if (error) throw error
  if (!owner || !commentOwnerToken(owner)) return { needsReconnect: true } as const
  const comments = (await findRecoveryComments(owner, rules, postId, { historical: true }))
    .filter((candidate) => candidate.rule.id === rule.id)
    .map((candidate) => candidate.comment)
  return { db, owner, rule, comments }
}

function unauthorized() {
  return NextResponse.json({ error: "Sign in to Instagram again to review comments." }, { status: 401 })
}

export async function GET(request: NextRequest) {
  const userId = await getInstagramSession(request)
  if (!userId) return unauthorized()
  try {
    const context = await loadComments(userId, request.nextUrl.searchParams.get("ruleId"), request.nextUrl.searchParams.get("postId"))
    if (!context) return NextResponse.json({ error: "Active keyword automation or post not found." }, { status: 404 })
    if ("needsReconnect" in context) return NextResponse.json({ error: "Reconnect Instagram to review comments." }, { status: 401 })
    const deliveries = await getCommentDeliveries(context.db, userId, context.comments.map((comment) => comment.id))
    return NextResponse.json({
      comments: context.comments.filter((comment) => !deliveries.get(comment.id)?.private).map((comment) => ({
        id: comment.id, text: comment.text, username: comment.username || comment.from?.username, timestamp: comment.timestamp,
      })),
    })
  } catch (error) {
    console.error("[past-comments] Could not load comments", error)
    return NextResponse.json({ error: "Could not load comments. Check your Instagram connection and try again." }, { status: 502 })
  }
}

export async function POST(request: NextRequest) {
  const userId = await getInstagramSession(request)
  if (!userId) return unauthorized()
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Expected a JSON request." }, { status: 415 })
  }
  const body = await request.json().catch(() => null)
  if (typeof body?.commentId !== "string" || !/^\d{1,32}$/.test(body.commentId)) {
    return NextResponse.json({ error: "Choose an Instagram comment." }, { status: 400 })
  }

  try {
    const context = await loadComments(userId, body.ruleId, body.postId)
    if (context && "needsReconnect" in context) return NextResponse.json({ error: "Reconnect Instagram to reply." }, { status: 401 })
    const comment = context?.comments.find((comment) => comment.id === body.commentId)
    if (!context || !comment) return NextResponse.json({ error: "That comment is no longer eligible for this automation." }, { status: 404 })
    if (context.owner.sending_paused) return NextResponse.json({ error: "Sending is paused. Resume it in Settings." }, { status: 409 })

    const result = await deliverCommentAutomation(context.db, context.owner, context.rule, comment, { privateOnly: true, recovering: true })
    if (result.private === "sent") return NextResponse.json({ success: true })
    if (result.private === "rate_limited") {
      return NextResponse.json({ error: "Instagram is limiting replies. Try again later." }, { status: 429 })
    }
    return NextResponse.json({ error: "Instagram did not confirm delivery. Check the conversation before sending again." }, { status: 409 })
  } catch (error) {
    console.error("[past-comments] Could not complete comment reply", error)
    return NextResponse.json({ error: "Could not complete the reply. Check the conversation before sending again." }, { status: 502 })
  }
}
