/* @ts-nocheck */

import { createHash } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { isInstagramId } from "@/lib/instagram-session"
import { verifyInstagramWebhook } from "@/lib/instagram-signatures"
import {
  sendTextDM,
  sendSenderAction,
  fetchProfile,
} from "@/lib/instagram-api"
import { generateAIReply } from "@/lib/ai-reply"
import { bumpUnlockAttempt, clearUnlockAttempts, unlockKey } from "@/lib/unlock-tracking"
import { keywordMatches, matchCommentAutomation, matchStoryAutomation, parseContent } from "@/lib/automation-matching"
import { COMMENT_OWNER_FIELDS, commentOwnerToken, deliverCommentAutomation, isOwnComment } from "@/lib/comment-automation"
import { sendAutomationResponse, sendFollowGate, verifyFollowStatus } from "@/lib/automation-response"

const WEBHOOK_VERIFY_TOKEN = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN
const WEBHOOK_OWNER_FIELDS = `${COMMENT_OWNER_FIELDS},groq_auto_reply_enabled,groq_api_key,ai_context,ai_base_url,ai_model`
// Max times we'll send the gate card for an unverifiable follow status on a single unlock event.
// After this, we send a single "couldn't verify your follow" message and stop spamming the user.
const UNLOCK_GATE_MAX_ATTEMPTS = 3

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const mode = searchParams.get("hub.mode")
  const token = searchParams.get("hub.verify_token")
  const challenge = searchParams.get("hub.challenge")

  if (mode === "subscribe" && WEBHOOK_VERIFY_TOKEN && token === WEBHOOK_VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }
  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

function responsePreviewText(content: any): string {
  if (content.text_buttons?.text) return content.text_buttons.text
  if (content.message) return content.message
  if (content.card) return `[Card] ${content.card.title}`
  if (content.media?.url) return `[${content.media.type || "media"}]`
  return "[automation]"
}

// Unlock-attempt counter is in lib/unlock-tracking.ts -- uses Supabase
// unlock_attempts table so the 3-attempt cap works across Vercel instances.

type MessagingEventKey = {
  sender: { id: string }
  timestamp?: number
  message?: { mid?: string }
  postback?: { mid?: string; payload?: string }
  reaction?: { story_id?: string; mid?: string; action?: string; reaction?: string; emoji?: string }
}

async function claimMessagingEvent(db: Awaited<ReturnType<typeof getSupabaseServerClient>>, ownerId: string, event: MessagingEventKey) {
  const mid = event.message?.mid ?? event.postback?.mid
  let eventKey: unknown[] | null = null
  if (typeof mid === "string" && mid) {
    eventKey = [event.postback ? "postback" : "message", mid]
  } else if (Number.isSafeInteger(event.timestamp)) {
    if (event.postback?.payload) eventKey = ["postback", event.sender.id, event.timestamp, event.postback.payload]
    if (event.reaction?.story_id) {
      const { story_id, action, reaction, emoji } = event.reaction
      eventKey = ["story_reaction", event.sender.id, event.timestamp, story_id, action, reaction, emoji]
    }
  }
  if (!eventKey) return false
  const digest = createHash("sha256").update(JSON.stringify(["instagram-messaging", ownerId, eventKey])).digest("hex")
  const id = [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20), digest.slice(20, 32)].join("-")
  const { error } = await db.from("webhook_events").insert({ id, event_type: "instagram_messaging_claim", user_id: ownerId })
  if (error?.code === "23505") return false
  if (error) throw error
  if (event.message?.mid) {
    // Pre-P0 deliveries can already have this incoming message in the inbox.
    const { data, error: lookupError } = await db.from("messages").select("id")
      .eq("user_id", ownerId).eq("id", event.message.mid).maybeSingle()
    if (lookupError) throw lookupError
    if (data) return false
  }
  return true
}

export async function POST(request: NextRequest) {
  const rawBody = Buffer.from(await request.arrayBuffer())
  if (!verifyInstagramWebhook(rawBody, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
  }
  let body
  try {
    body = JSON.parse(rawBody.toString("utf8"))
  } catch {
    return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 })
  }
  if (body?.object !== "instagram" || !Array.isArray(body.entry)) return NextResponse.json({ ok: true })

  try {
    const supabase = await getSupabaseServerClient()
    for (const entry of body.entry) {
      const webhookId = entry?.id
      if (!isInstagramId(webhookId)) continue
      const { data: user, error: ownerError } = await supabase.from("users").select(WEBHOOK_OWNER_FIELDS)
        .eq("business_account_id", webhookId).not("connection_id", "is", null).maybeSingle()
      if (ownerError) throw ownerError
      if (!user) continue
      const token = commentOwnerToken(user)
      const canSend = Boolean(token && !user.sending_paused)
      const sender = { ownerId: user.id, connectionId: user.connection_id }
      const changes = Array.isArray(entry.changes) ? entry.changes : []
      const events = Array.isArray(entry.messaging) ? entry.messaging : []
      const rules = canSend ? await supabase.from("automations").select("*")
        .eq("user_id", user.id).eq("is_active", true).order("created_at", { ascending: false }) : { data: [], error: null }
      if (rules.error) throw rules.error
      const automations = rules.data ?? []

      for (const change of changes) {
        const value = change?.value
        if (change?.field !== "comments" || typeof value?.text !== "string" || !isInstagramId(value.id) || !isInstagramId(value.media?.id)) continue
        if (value.media.owner?.id && String(value.media.owner.id) !== webhookId) continue
        const comment = { id: String(value.id), text: value.text, from: value.from }
        if (value.from?.id === webhookId || isOwnComment(user, comment)) continue
        const match = matchCommentAutomation(automations, String(value.media.id), comment.text)
        if (!match || (value.parent_id && parseContent(match.response_content).include_replies !== true)) continue

        await deliverCommentAutomation(supabase, user, match, comment)
      }

      const messaging = []
      for (const event of events) {
        if (!isInstagramId(event?.sender?.id) || event.recipient?.id !== webhookId ||
            event.sender.id === webhookId || event.read || event.delivery || event.message?.is_echo) continue
        if (await claimMessagingEvent(supabase, user.id, event)) messaging.push(event)
      }

      const handledStoryEvents = new Set()
      for (const event of messaging) {
        const senderId = event.sender.id
        if ([event.recipient.id, webhookId, user.business_account_id, user.page_id].includes(senderId)) continue
        const match = matchStoryAutomation(automations, event)
        if (!match) continue
        handledStoryEvents.add(event)

        const content = parseContent(match.response_content)
        const recipient = { id: senderId }
        if (token && content.check_follow === true) {
          const follow = await verifyFollowStatus(senderId, token)
          if (follow.follows === false || follow.error === "auth") {
            await sendFollowGate({ ...sender, ruleId: match.id }, recipient, content, { username: user.username, ruleId: match.id })
            continue
          }
        }
        await sendAutomationResponse({ ...sender, ruleId: match.id }, recipient, content)
      }

      // ============================================================
      //  PART B: DIRECT MESSAGES
      // ============================================================
      if (messaging.length) {
        for (const event of messaging) {
          if (event.reaction) continue
          const senderId = event.sender.id
          if (senderId === webhookId || senderId === user.business_account_id || senderId === user.page_id) continue

          let triggerType = ""
          let triggerValue = ""

          if (event.message?.quick_reply?.payload) {
            triggerType = "postback"
            triggerValue = event.message.quick_reply.payload
          } else if (event.message?.text) {
            triggerType = "keyword"
            triggerValue = event.message.text.toLowerCase().trim()
          } else if (event.postback?.payload) {
            triggerType = "postback"
            triggerValue = event.postback.payload
          } else {
            continue
          }

          // Inbox bookkeeping runs alongside delivery, not ahead of it. Always
          // joined below so serverless shutdown cannot discard pending writes.
          const incomingSaved = (async () => {
          let conv = null
          try {
            const { data: existing } = await supabase
              .from("conversations")
              .select("id")
              .eq("user_id", user.id)
              .eq("recipient_id", senderId)
              .single()

            if (!existing) {
              let realUsername = `cnt_${senderId.slice(0, 5)}...`
              const profile = token && await fetchProfile(token, senderId)
              if (profile && profile.username) realUsername = profile.username

              const { data: newConv, error: insertError } = await supabase
                .from("conversations")
                .insert({
                  user_id: user.id,
                  recipient_id: senderId,
                  recipient_username: realUsername,
                  last_message_at: new Date().toISOString(),
                })
                .select("id")
                .single()
              if (insertError?.code === "23505") {
                const { data: concurrent, error } = await supabase.from("conversations").select("id")
                  .eq("user_id", user.id).eq("recipient_id", senderId).maybeSingle()
                if (error) throw error
                conv = concurrent
              } else {
                if (insertError) throw insertError
                conv = newConv
              }
            } else {
              conv = existing
              await supabase
                .from("conversations")
                .update({ last_message_at: new Date().toISOString() })
                .eq("id", existing.id)
                .eq("user_id", user.id)
            }

            if (conv) {
              await supabase.from("messages").insert({
                id: event.message?.mid ? `ig_in:${user.id}:${event.message.mid}` : `mid_${Date.now()}_${Math.random()}`,
                conversation_id: conv.id,
                user_id: user.id,
                sender_id: senderId,
                sender_username: "User",
                content: triggerValue,
                is_from_instagram: true,
              })
            }
          } catch (err) {
            console.error("[webhook] Failed to save incoming message")
          }
          return conv
          })()

          try {
          // ---------- Match automation ----------
                    if (!token || !canSend || handledStoryEvents.has(event)) continue
                    const dmAutomations = automations.filter((a: any) => a.trigger_source === "dm" || !a.trigger_source)
                    let match = null

                    const isUnlockEvent = triggerType === "postback" && triggerValue.startsWith("UNLOCK_CONTENT_")

                    if (triggerType === "postback") {
                      if (isUnlockEvent) {
                        const ruleId = triggerValue.replace("UNLOCK_CONTENT_", "")
                        match = automations.find((a) => a.id === ruleId)
                      } else if (triggerValue.startsWith("ICE_BREAKER_")) {
                        const iceBreakerId = triggerValue.replace("ICE_BREAKER_", "")
                        const { data: ib } = await supabase
                          .from("ice_breakers")
                          .select("*")
                          .eq("id", iceBreakerId)
                          .eq("user_id", user.id)
                          .eq("is_active", true)
                          .single()
                        if (ib) {
                          match = { name: "Ice Breaker: " + ib.question, response_content: { message: ib.response } }
                        }
                      } else {
                        match = automations.find((a) => a.trigger_type === "postback" && a.trigger_value === triggerValue)
                        // Quick reply payloads can also match keyword rules
                        if (!match) {
                          match = dmAutomations.find(
                            (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue.toLowerCase(), false),
                          )
                        }
                      }
                    } else {
                      match = dmAutomations.find(
                        (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue, false),
                      )
                      const isStoryMessage = event.message?.reply_to?.story
                        || event.message?.attachments?.some((attachment: { type?: string }) => attachment.type === "story_mention")
                      if (!match && !isStoryMessage) {
                        match = dmAutomations.find(
                          (a) => a.trigger_type === "keyword" && keywordMatches(a.trigger_value, triggerValue),
                        )
                      }
                    }

                    if (!match) {
                      // AI fallback: if no keyword rule matched, try AI auto-reply
                      if (user.groq_auto_reply_enabled && triggerType !== "postback") {
                        await sendSenderAction(sender, senderId, "mark_seen")
                        const conv = await incomingSaved // AI needs history; keyword replies do not.
                        const { data: recentMessages } = conv
                          ? await supabase
                              .from("messages")
                              .select("content, is_from_instagram")
                              .eq("conversation_id", conv.id)
                              .eq("user_id", user.id)
                              .order("created_at", { ascending: false })
                              .limit(10)
                          : { data: [] }
                        const history = (recentMessages || []).reverse().map((message: any) => ({
                          role: message.is_from_instagram ? "user" as const : "assistant" as const,
                          content: message.content,
                        }))
                        const aiReply = await generateAIReply(triggerValue, user.ai_context || "", history, user.groq_api_key, user.ai_base_url, user.ai_model)
                        if (aiReply) {
                          await sendSenderAction(sender, senderId, "typing_on")
                          const result = await sendTextDM(sender, { id: senderId }, aiReply)
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").insert({
                                id: `mid_ai_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: user.business_account_id,
                                sender_username: user.username,
                                content: aiReply,
                                is_from_instagram: false,
                              })
                            } catch (e) {
                              console.error("[webhook] Failed to save AI reply")
                            }
                          }
                        }
                      }
                      continue
                    }

                    if (!match) continue
                    const ruleSender = { ...sender, ruleId: match.id }

                    const content = parseContent(match.response_content)

                    // Mark message as seen for human-like flow
                    if (content.mark_seen !== false) {
                      await sendSenderAction(ruleSender, senderId, "mark_seen")
                    }

                    // ---------- Follow gate for DMs ----------
                    const attemptKey = unlockKey(senderId, match.id)

                    if (content.check_follow === true) {
                      if (isUnlockEvent) {
                        // Explicit unlock path: user tapped "I Followed!" — re-verify before delivering.
                        // Rate-limit gate cards on unverifiable results; after N attempts, send a single
                        // "we couldn't verify" message and stop responding for this sender+rule.
                        const followResult = await verifyFollowStatus(senderId, token)

                        if (followResult.follows === true) {
                          await clearUnlockAttempts(attemptKey, user.id)
                          const result = await sendAutomationResponse(ruleSender, { id: senderId }, content)
                          const conv = await incomingSaved
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").insert({
                                id: `mid_reply_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: user.business_account_id,
                                sender_username: user.username,
                                content: responsePreviewText(content),
                                is_from_instagram: false,
                              })
                            } catch (e) {
                              console.error("[webhook] Failed to save outgoing message")
                            }
                          }
                        } else if (followResult.follows === false) {
                          await clearUnlockAttempts(attemptKey, user.id)
                          const result = await sendFollowGate(ruleSender, { id: senderId }, content, { username: user.username, ruleId: match.id, title: "❌ Not Following Yet!", subtitle: `We couldn't verify your follow. Please follow @${user.username} and click the button again.` }, true)
                          const conv = await incomingSaved
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").insert({
                                id: `mid_reply_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: user.business_account_id,
                                sender_username: user.username,
                                content: "[Verification Failed]",
                                is_from_instagram: false,
                              })
                            } catch (e) {
                              console.error("[webhook] Failed to save outgoing message")
                            }
                          }
                        } else {
                                                  // null → unverifiable. Cap the loop.
                                                  const attempts = await bumpUnlockAttempt(attemptKey, ruleSender)
                                                  if (attempts === null) continue
                                                  if (attempts > UNLOCK_GATE_MAX_ATTEMPTS) {
                                                    await clearUnlockAttempts(attemptKey, user.id)
                                                    const result = await sendTextDM(
                                                      ruleSender,
                                                      { id: senderId },
                                                      "⚠️ We couldn't verify your follow yet. Please reach out if this keeps happening.",
                                                    )
                                                    const conv = await incomingSaved
                                                    if (result?.ok && conv) {
                                                      try {
                                                        await supabase.from("messages").insert({
                                                          id: `mid_reply_${Date.now()}_${Math.random()}`,
                                                          conversation_id: conv.id,
                                                          user_id: user.id,
                                                          sender_id: user.business_account_id,
                                                          sender_username: user.username,
                                                          content: "[Verification Unavailable — capped]",
                                                          is_from_instagram: false,
                                                        })
                                                      } catch (e) {
                                                        console.error("[webhook] Failed to save outgoing message")
                                                      }
                                                    }
                                                  } else {
                                                    const result = await sendFollowGate(ruleSender, { id: senderId }, content, { username: user.username, ruleId: match.id, subtitle: `Please follow @${user.username} to see this!` }, true)
                                                    const conv = await incomingSaved
                                                    if (result?.ok && conv) {
                                                      try {
                                                        await supabase.from("messages").insert({
                                                          id: `mid_reply_${Date.now()}_${Math.random()}`,
                                                          conversation_id: conv.id,
                                                          user_id: user.id,
                                                          sender_id: user.business_account_id,
                                                          sender_username: user.username,
                                                          content: `[Locked Content Gate — attempt ${attempts}/${UNLOCK_GATE_MAX_ATTEMPTS}]`,
                                                          is_from_instagram: false,
                                                        })
                                                      } catch (e) {
                                                        console.error("[webhook] Failed to save outgoing message")
                                                      }
                                                    }
                                                  }
                                                }
                                              } else {
                                                // Initial keyword/postback (not the unlock event) — verify once before locking
                                                const followResult = await verifyFollowStatus(senderId, token)

                                                if (followResult.follows === true) {
                          await clearUnlockAttempts(attemptKey, user.id)
                          const result = await sendAutomationResponse(ruleSender, { id: senderId }, content)
                          const conv = await incomingSaved
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").insert({
                                id: `mid_reply_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: user.business_account_id,
                                sender_username: user.username,
                                content: responsePreviewText(content),
                                is_from_instagram: false,
                              })
                            } catch (e) {
                              console.error("[webhook] Failed to save outgoing message")
                            }
                          }
                        } else if (followResult.follows === false) {
                          await clearUnlockAttempts(attemptKey, user.id)
                          const result = await sendFollowGate(ruleSender, { id: senderId }, content, { username: user.username, ruleId: match.id, subtitle: `Please follow @${user.username} to see this!` })
                          const conv = await incomingSaved
                          if (result?.ok && conv) {
                            try {
                              await supabase.from("messages").insert({
                                id: `mid_reply_${Date.now()}_${Math.random()}`,
                                conversation_id: conv.id,
                                user_id: user.id,
                                sender_id: user.business_account_id,
                                sender_username: user.username,
                                content: "[Locked Content Gate]",
                                is_from_instagram: false,
                              })
                            } catch (e) {
                              console.error("[webhook] Failed to save outgoing message")
                            }
                          }
                        } else {
                          // null → unverifiable. Distinguish auth vs transient. Auth fail-CLOSED:
                          // send gate, don't deliver content (matches comment/story branches).
                          // Only transient 5xx/timeouts fail OPEN and deliver content.
                          const isAuthError = followResult.error === 'auth'
                          if (isAuthError) {
                            const result = await sendFollowGate(ruleSender, { id: senderId }, content, { username: user.username, ruleId: match.id, title: "❌ Verification Failed", subtitle: `We can't verify your follow status. Please follow @${user.username} and try again.` })
                            const conv = await incomingSaved
                            if (result?.ok && conv) {
                              try {
                                await supabase.from("messages").insert({
                                  id: `mid_reply_${Date.now()}_${Math.random()}`,
                                  conversation_id: conv.id,
                                  user_id: user.id,
                                  sender_id: user.business_account_id,
                                  sender_username: user.username,
                                  content: "[Auth Failure — Gate Sent]",
                                  is_from_instagram: false,
                                })
                              } catch (e) {
                                console.error("[webhook] Failed to save outgoing message")
                              }
                            }
                          } else {
                            // Transient failure — fail OPEN on initial trigger
                            const result = await sendAutomationResponse(ruleSender, { id: senderId }, content)
                            const conv = await incomingSaved
                            if (result?.ok && conv) {
                              try {
                                await supabase.from("messages").insert({
                                  id: `mid_reply_${Date.now()}_${Math.random()}`,
                                  conversation_id: conv.id,
                                  user_id: user.id,
                                  sender_id: user.business_account_id,
                                  sender_username: user.username,
                                  content: responsePreviewText(content),
                                  is_from_instagram: false,
                                })
                              } catch (e) {
                                console.error("[webhook] Failed to save outgoing message")
                              }
                            }
                          }
                        }
                      }
                    } else {
                      // No follower check required
                      const result = await sendAutomationResponse(ruleSender, { id: senderId }, content)
                      const conv = await incomingSaved
                      if (result?.ok && conv) {
                        try {
                          await supabase.from("messages").insert({
                            id: `mid_reply_${Date.now()}_${Math.random()}`,
                            conversation_id: conv.id,
                            user_id: user.id,
                            sender_id: user.business_account_id,
                            sender_username: user.username,
                            content: responsePreviewText(content),
                            is_from_instagram: false,
                          })
                        } catch (e) {
                          console.error("[webhook] Failed to save outgoing message")
                        }
                      }
                    }
          } finally {
            await incomingSaved
          }
        }
      }
    }
    return NextResponse.json({ ok: true })
  } catch {
    console.error("[webhook] Could not process Instagram events")
    return NextResponse.json({ error: "Webhook processing unavailable" }, { status: 503 })
  }
}
