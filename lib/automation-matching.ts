import { automationPostIds } from "./automation-posts"
import type { Automation, ResponseContent } from "./types"

export function parseContent(raw: unknown): ResponseContent {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === "object" ? parsed : { message: raw }
    } catch {
      return { message: raw }
    }
  }
  return raw && typeof raw === "object" ? raw as ResponseContent : {}
}

export function keywordMatches(triggerValue: string, text: string, allowWildcard = true) {
  return (triggerValue || "").split(",").map((keyword) => keyword.trim()).filter(Boolean).some((keyword) => {
    if (keyword === "*") return allowWildcard
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    return new RegExp(`\\b${escaped}\\b`, "i").test(text)
  })
}

export function matchCommentAutomation(rules: Automation[], mediaId: string, text: string) {
  const commentRules = rules.filter((rule) => rule.trigger_source === "comment" && rule.is_active !== false)
  const scoped = commentRules.filter((rule) => automationPostIds(rule.specific_media_id).includes(mediaId))
  const global = commentRules.filter((rule) => !automationPostIds(rule.specific_media_id).length)
  const matchKeyword = (rule: Automation) => rule.trigger_type === "keyword" && keywordMatches(rule.trigger_value, text, false)
  const matchAny = (rule: Automation) => rule.trigger_type === "keyword" && keywordMatches(rule.trigger_value, text)

  return scoped.find((rule) => rule.trigger_type === "reply_all") ?? scoped.find(matchKeyword) ?? scoped.find(matchAny)
    ?? global.find(matchKeyword) ?? global.find(matchAny) ?? global.find((rule) => rule.trigger_type === "reply_all")
}

const REACTION_NAMES: Record<string, string> = {
  love: "❤", heart: "❤", like: "👍", thumbsup: "👍", fire: "🔥", haha: "😂", wow: "😮", sad: "😢", angry: "😠",
}

function normalizedReaction(value: string) {
  const normalized = value.trim().toLowerCase().replace(/[\uFE0E\uFE0F]/g, "")
  return Object.hasOwn(REACTION_NAMES, normalized) ? REACTION_NAMES[normalized] : normalized
}

const ANY_STORY = new Set(["ALL", "ALL_MENTIONS", "ALL_REACTIONS", "*"])

type StoryEvent = {
  reaction?: { action?: string; emoji?: string; reaction?: string; story_id?: string }
  message?: {
    text?: string
    reply_to?: { story?: { id?: string } }
    attachments?: { type: string; payload?: { id?: string; url?: string } }[]
  }
}

export function matchStoryAutomation(rules: Automation[], event: StoryEvent) {
  const story = event.message?.reply_to?.story
  const mention = event.message?.attachments?.find((attachment) => attachment.type === "story_mention")
  const reaction = event.reaction
  if (reaction?.action === "unreact") return
  const storyId = story?.id || reaction?.story_id || mention?.payload?.id || mention?.payload?.url
  if (!story && !mention && !reaction?.story_id) return

  const text = event.message?.text?.trim() || ""
  const emojiOnly = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D]+$/u.test(text)
  const reactionValue = normalizedReaction(reaction?.emoji || reaction?.reaction || (emojiOnly ? text : ""))
  const storyRules = rules.filter((rule) => rule.trigger_source === "story" && rule.is_active !== false)

  function find(type: "mention" | "reaction" | "reply", matches: (rule: Automation) => boolean) {
    const eligible = storyRules.filter((rule) => rule.trigger_type === type)
    return eligible.find((rule) => {
      const postIds = automationPostIds(rule.specific_media_id)
      return !!storyId && postIds.includes(storyId) && matches(rule)
    }) ?? eligible.find((rule) => !automationPostIds(rule.specific_media_id).length && matches(rule))
  }

  const matchesAny = (rule: Automation) => !rule.trigger_value?.trim() || ANY_STORY.has(rule.trigger_value.trim().toUpperCase())
  if (mention) return find("mention", () => true)
  if (reactionValue) {
    const matched = find("reaction", (rule) => matchesAny(rule) || rule.trigger_value.split(",")
      .some((value) => normalizedReaction(value) === reactionValue))
    if (matched || !story) return matched
  }
  if (!story) return

  return find("reply", (rule) => matchesAny(rule) || (!!text && (keywordMatches(rule.trigger_value, text)
    || rule.trigger_value.split(",").some((value) => value.trim().toLowerCase() === text.toLowerCase()))))
}
