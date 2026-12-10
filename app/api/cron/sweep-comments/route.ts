import { timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { parseContent } from "@/lib/automation-matching"
import { COMMENT_OWNER_FIELDS, deliverCommentAutomation, getCommentDeliveries } from "@/lib/comment-automation"
import { alreadyRepliedPublicly, findRecoveryComments, getCommentAutomations, getRecoveryPosts } from "@/lib/comment-recovery"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

export const maxDuration = 120

function rotate<T>(items: T[], tick: number) {
  const offset = items.length ? tick % items.length : 0
  return [...items.slice(offset), ...items.slice(0, offset)]
}

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  const expected = Buffer.from(`Bearer ${secret || ""}`)
  const authorization = Buffer.from(request.headers.get("authorization") || "")
  if (!secret || authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getSupabaseAdmin()
  const now = Date.now()
  const deadline = now + 50_000
  const tick = Math.floor(now / (5 * 60 * 1000))
  const report = { checkedPosts: 0, attempted: 0, privateReplies: 0, publicReplies: 0, failures: 0, rateLimited: 0 }
  const { data: owners, error } = await db.from("users").select(COMMENT_OWNER_FIELDS)
    .not("connection_id", "is", null).not("access_token", "is", null)
    .eq("sending_paused", false).gt("token_expires_at", new Date(now).toISOString())
    .order("id").limit(1000)
  if (error) {
    console.error("[comment sweep] Could not load accounts", error)
    return NextResponse.json({ error: "Could not load Instagram accounts" }, { status: 503 })
  }

  const canContinue = () => report.attempted < 20 && Date.now() < deadline
  for (const owner of rotate(owners || [], tick)) {
    if (!canContinue()) break
    try {
      const rules = await getCommentAutomations(db, owner.id)
      const posts = await getRecoveryPosts(owner, rules)
      scanPosts: for (const postId of rotate(posts, tick)) {
        if (!canContinue()) break
        try {
          const candidates = await findRecoveryComments(owner, rules, postId, { deadline })
          const existing = await getCommentDeliveries(db, owner.id, candidates.map(({ comment }) => comment.id))
          report.checkedPosts++
          for (const { comment, rule } of candidates) {
            if (!canContinue()) break scanPosts
            const mode = parseContent(rule.response_content).reply_mode || "both"
            const state = existing.get(comment.id)
            const needsPrivate = mode !== "public_only" && !state?.private
            const needsPublic = mode !== "dm_only" && !state?.public && (mode === "public_only" || state?.private === "sent" || needsPrivate)
            if (!needsPrivate && !needsPublic) continue

            report.attempted++
            const result = await deliverCommentAutomation(db, owner, rule, comment, {
              recovering: true,
              alreadyPublic: needsPublic ? () => alreadyRepliedPublicly(owner, comment.id) : undefined,
            })
            if (needsPrivate && result.private === "sent") report.privateReplies++
            if (needsPublic && result.public === "sent") report.publicReplies++
            if (result.private === "rate_limited" || result.public === "rate_limited") {
              report.rateLimited++
              break scanPosts
            }
            if ([result.private, result.public].some((state) => state === "rejected" || state === "uncertain")) report.failures++
          }
        } catch (error) {
          report.failures++
          console.error("[comment sweep] Post recovery failed", { postId, error })
        }
      }
    } catch (error) {
      report.failures++
      console.error("[comment sweep] Account recovery failed", error)
    }
  }

  return NextResponse.json(report)
}
