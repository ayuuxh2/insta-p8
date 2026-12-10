"use client"

import { useState, useEffect, useMemo, useRef, type Ref } from "react"
import {
  Plus, Trash2, Film, Check, MessageCircle, AtSign, Heart,
  MessageSquare, Image as ImageIcon, Timer, Eye, Lock,
  Link2, ChevronRight, ChevronLeft, Loader2, Globe,
} from "lucide-react"
import { TagInput } from "@/components/ui/tag-input"
import type { ProButton, QuickReplyOption, Automation, ResponseContent } from "@/lib/types"
import { automationPostIds, MAX_AUTOMATION_POSTS } from "@/lib/automation-posts"
import { parseContent } from "@/lib/automation-matching"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import styles from "@/app/dashboard/dashboard.module.css"

interface CreateRuleFormProps {
  userId: string
  triggerSource: "comment" | "dm" | "story"
  onSuccess: () => void
  editRule?: Automation | null
}

const STEPS = [
  { key: "trigger", label: "Trigger" },
  { key: "response", label: "Reply" },
  { key: "settings", label: "Review" },
] as const

export function CreateRuleForm({ userId, triggerSource, onSuccess, editRule }: CreateRuleFormProps) {
  const isEditing = !!editRule
  const [step, setStep] = useState(0)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const shouldFocusStep = useRef(false)

  function goToStep(next: number) {
    if (next === step) return
    shouldFocusStep.current = true
    setStep(next)
  }

  useEffect(() => {
    if (!shouldFocusStep.current) return
    stepHeading.current?.focus()
    shouldFocusStep.current = false
  }, [step])

  /* ---------- WHEN ---------- */
  const [triggers, setTriggers] = useState<string[]>([])
  const [storyTriggerType, setStoryTriggerType] = useState<"mention" | "reaction" | "reply">("mention")
  const [selectedPostIds, setSelectedPostIds] = useState<string[] | null>(null)
  const hasSelectedReelOption = selectedPostIds !== null

  /* ---------- THEN ---------- */
  const [type, setType] = useState<"text" | "buttons" | "card" | "media">("text")
  const [messageText, setMessageText] = useState("")
  const [cardTitle, setCardTitle] = useState("")
  const [cardSubtitle, setCardSubtitle] = useState("")
  const [cardImage, setCardImage] = useState("")
  const [buttons, setButtons] = useState<ProButton[]>([])
  const [mediaUrl, setMediaUrl] = useState("")
  const [mediaType, setMediaType] = useState<"image" | "video" | "audio">("image")
  const [quickReplies, setQuickReplies] = useState<QuickReplyOption[]>([])

  /* ---------- Public comment reply ---------- */
  const [replyMode, setReplyMode] = useState<"both" | "dm_only" | "public_only">("both")
  const [publicReplies, setPublicReplies] = useState<string[]>([])
  const [includeReplies, setIncludeReplies] = useState(false)

  /* ---------- EXTRAS ---------- */
  const [name, setName] = useState("")
  const [checkFollow, setCheckFollow] = useState(false)
  const [gateText, setGateText] = useState("")
  const [notFollowText, setNotFollowText] = useState("")
  const [gateButtonLabel, setGateButtonLabel] = useState("")
  const [gateLinkLabel, setGateLinkLabel] = useState("")
  const [gateShowLink, setGateShowLink] = useState(true)
  const [delaySeconds, setDelaySeconds] = useState(0)
  const [typingIndicator, setTypingIndicator] = useState(false)

  const [saving, setSaving] = useState(false)
  const [reels, setReels] = useState<Array<{ id: string; caption?: string; image_url?: string | null; media_type: string }>>([])
  const [loadingReels, setLoadingReels] = useState(triggerSource === "comment")
  const [mediaError, setMediaError] = useState(false)
  const [mediaAttempt, setMediaAttempt] = useState(0)

  useEffect(() => {
    if (!userId || triggerSource !== "comment") return
    const controller = new AbortController()
    setLoadingReels(true)
    setMediaError(false)
    fetch("/api/instagram/media?" + new URLSearchParams({ userId }), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Media unavailable")
        const data = await response.json()
        const list = Array.isArray(data) ? data : data.data
        if (!Array.isArray(list)) throw new Error("Invalid media response")
        if (!controller.signal.aborted) setReels(list)
      })
      .catch(() => { if (!controller.signal.aborted) setMediaError(true) })
      .finally(() => { if (!controller.signal.aborted) setLoadingReels(false) })
    return () => controller.abort()
  }, [userId, triggerSource, mediaAttempt])

  /* Prefill on edit */
  useEffect(() => {
    if (!editRule) return
    const content = parseContent(editRule.response_content)

    setName(editRule.name)
    if (["mention", "reaction", "reply"].includes(editRule.trigger_type)) {
      setStoryTriggerType(editRule.trigger_type as any)
    }
    const rawTriggers = (editRule.trigger_value || "")
      .split(",").map((t) => t.trim())
      .filter((t) => t && !["ALL", "ALL_COMMENTS", "ALL_MENTIONS", "ALL_REACTIONS"].includes(t.toUpperCase()))
    setTriggers(rawTriggers)

    if (content.media?.url) {
      setType("media"); setMediaUrl(content.media.url); setMediaType(content.media.type || "image"); setMessageText(content.message || "")
    } else if (content.text_buttons) {
      setType("buttons")
      setMessageText(content.text_buttons.text || "")
      setButtons((content.text_buttons.buttons || []).map((button: Omit<ProButton, "id">, i: number) => ({ ...button, id: `button-${i}` })))
    } else if (content.card) {
      setType("card"); setCardTitle(content.card.title || ""); setCardSubtitle(content.card.subtitle || ""); setCardImage(content.card.image_url || "")
      setButtons((content.card.buttons || []).map((b: any, i: number) => ({ id: `${Date.now()}_${i}`, ...b })))
    } else {
      setType("text"); setMessageText(content.message || "")
    }
    setQuickReplies((content.quick_replies || []).map((q: any, i: number) => ({ id: `${Date.now()}_qr${i}`, title: q.title, payload: q.payload })))
    setReplyMode(content.reply_mode || "both")
    setPublicReplies(content.public_replies || [])
    setIncludeReplies(content.include_replies === true)
    setCheckFollow(content.check_follow === true)
    setGateText(content.gate_text || "")
    setNotFollowText(content.not_follow_text || "")
    setGateButtonLabel(content.gate_button_label || "")
    setGateLinkLabel(content.gate_link_label || "")
    setGateShowLink(content.gate_show_follow_link !== false)
    setDelaySeconds(Number(content.delay_seconds) || 0)
    setTypingIndicator(content.typing_indicator === true)
    
    setSelectedPostIds(automationPostIds(editRule.specific_media_id))
  }, [editRule])

  /* Auto name */
  useEffect(() => {
    if (name || isEditing) return
    const isReplyAll = triggerSource === "comment" && triggers.length === 0
    if (isReplyAll) setName("Reply to every comment")
    else if (triggers[0] === "*") setName(`Reply to every ${triggerSource === "dm" ? "DM" : triggerSource === "comment" ? "comment" : "story reply"}`)
    else if (triggers.length > 0) setName(`Reply to "${triggers[0]}"`)
  }, [triggers, name, isEditing, triggerSource])

  /* ---------- helpers ---------- */
  const togglePost = (id: string) => {
    const ids = selectedPostIds || []
    if (ids.includes(id)) {
      const remaining = ids.filter((selectedId) => selectedId !== id)
      setSelectedPostIds(remaining.length ? remaining : null)
    } else if (ids.length < MAX_AUTOMATION_POSTS) {
      setSelectedPostIds([...ids, id])
    }
  }

  const addButton = () => {
    if (buttons.length >= 3) return
    setButtons([...buttons, { id: Date.now().toString(), type: "web_url", title: "", url: "", payload: "" }])
  }
  const updateButton = (id: string, field: keyof ProButton, value: string) =>
    setButtons(buttons.map((b) => (b.id === id ? { ...b, [field]: value } : b)))
  const removeButton = (id: string) => setButtons(buttons.filter((b) => b.id !== id))

  const addQuickReply = () => {
    if (quickReplies.length >= 4) return
    setQuickReplies([...quickReplies, { id: Date.now().toString(), title: "" }])
  }
  const updateQuickReply = (id: string, title: string) =>
    setQuickReplies(quickReplies.map((q) => (q.id === id ? { ...q, title } : q)))
  const removeQuickReply = (id: string) => setQuickReplies(quickReplies.filter((q) => q.id !== id))

  const needsKeywords = triggerSource === "dm" || (triggerSource === "story" && storyTriggerType !== "mention")

  const whenValid = triggerSource === "comment" 
    ? hasSelectedReelOption // Comment trigger is valid once they select a specific post or global option
    : !needsKeywords || triggers.length > 0

  const buttonMessageTooLong = type === "buttons" && messageText.length > 640
  const validTextButtons = buttons.length > 0 && buttons.every((button) =>
    button.title.trim() && (button.type === "web_url" ? getButtonLink(button.url) : button.payload?.trim()),
  )
  const thenValid =
    replyMode === "public_only" ||
    (type === "buttons"
      ? messageText.trim().length > 0 && !buttonMessageTooLong && validTextButtons
      : hasDMContent(type, messageText, cardTitle, mediaUrl))
  const canSave = whenValid && thenValid && name.trim().length > 0

  const stepValid = [
    whenValid,  // step 0
    thenValid,  // step 1
    name.trim().length > 0, // step 2
  ]
  const validationHint = step === 0
    ? triggerSource === "comment" && !hasSelectedReelOption ? "Choose a post, reel, or All posts to continue." : needsKeywords && triggers.length === 0 ? "Add at least one keyword to continue." : ""
    : step === 1 && !thenValid
      ? buttonMessageTooLong ? "Keep your button message within 640 characters."
        : type === "buttons" && !validTextButtons ? "Add at least one button and fill in each label and action."
          : "Add the reply people should receive."
      : step === 2 && !name.trim() ? "Give this automation a name before publishing." : ""

  /* Plain-language summary sentence */
  const summary = useMemo(() => {
    const matchesAny = triggers.includes("*")
    const isReplyAll = triggerSource === "comment" && (triggers.length === 0 || matchesAny)
    const who =
      triggerSource === "comment"
        ? isReplyAll ? "anyone comments on your post" : `someone comments ${triggers.length ? `"${triggers[0]}"` : "a keyword"}`
        : triggerSource === "dm"
          ? matchesAny ? "someone DMs you" : `someone DMs you ${triggers.length ? `"${triggers[0]}"` : "a keyword"}`
          : storyTriggerType === "mention" ? "someone mentions you in a story"
            : storyTriggerType === "reaction" ? "someone reacts to your story"
              : "someone replies to your story"
    const directReply =
      type === "buttons" ? "send them a message with buttons"
        : type === "card" ? "send them a card with buttons"
          : type === "media" ? `send them ${mediaType === "image" ? "an image" : `a ${mediaType}`}`
            : "send them a DM"
    const what = triggerSource === "comment" && replyMode === "public_only" ? "reply publicly"
      : triggerSource === "comment" && replyMode === "both" ? "reply publicly and " + directReply
        : directReply
    return { who, what }
  }, [triggerSource, triggers, storyTriggerType, replyMode, type, mediaType])

  /* ---------- save ---------- */
  const handleSubmit = async () => {
    if (!canSave || saving) return
    setSaving(true)

    const isReplyAll = triggerSource === "comment" && triggers.length === 0

    const content: ResponseContent = { check_follow: checkFollow }
    if (checkFollow) {
      if (gateText.trim()) content.gate_text = gateText.trim()
      if (notFollowText.trim()) content.not_follow_text = notFollowText.trim()
      if (gateButtonLabel.trim()) content.gate_button_label = gateButtonLabel.trim().slice(0, 20)
      if (gateLinkLabel.trim()) content.gate_link_label = gateLinkLabel.trim().slice(0, 20)
      if (!gateShowLink) content.gate_show_follow_link = false
    }
    if (delaySeconds > 0) content.delay_seconds = delaySeconds
    if (typingIndicator) content.typing_indicator = true
    if (triggerSource === "comment") {
      content.reply_mode = replyMode
      if (publicReplies.length > 0) content.public_replies = publicReplies
      if (includeReplies) content.include_replies = true
    }
    if (type !== "buttons" && quickReplies.filter((q) => q.title.trim()).length > 0) {
      content.quick_replies = quickReplies.filter((q) => q.title.trim()).map((q) => ({ title: q.title.trim(), payload: q.payload }))
    }

    if (type === "text") {
      content.message = messageText
    } else if (type === "buttons") {
      content.text_buttons = {
        text: messageText.trim(),
        buttons: buttons.map((button) => ({
          type: button.type,
          title: button.title.trim().slice(0, 20),
          ...(button.type === "web_url" ? { url: getButtonLink(button.url) } : { payload: button.payload?.trim() }),
        })),
      }
    } else if (type === "media") {
      content.media = { type: mediaType, url: mediaUrl.trim() }
      if (messageText.trim()) content.message = messageText
    } else {
      const cleanButtons = buttons
        .map((b) => {
          if (b.type === "web_url") {
            let cleanUrl = b.url?.trim() || ""
            if (cleanUrl.startsWith("https://https://")) cleanUrl = cleanUrl.replace("https://https://", "https://")
            return { type: "web_url" as const, title: b.title, url: cleanUrl }
          }
          return { type: "postback" as const, title: b.title, payload: b.payload }
        })
        .filter((b) => b.title)
      content.card = { title: cardTitle, subtitle: cardSubtitle || undefined, image_url: cardImage || undefined, buttons: cleanButtons }
    }

    const payload = {
      userId,
      name,
      trigger_source: triggerSource,
      trigger_type: isReplyAll ? "reply_all" : triggerSource === "story" ? storyTriggerType : "keyword",
      trigger_value: isReplyAll ? "ALL_COMMENTS"
        : triggerSource === "story" && storyTriggerType === "mention" ? "ALL_MENTIONS"
          : triggerSource === "story" && storyTriggerType === "reaction" && triggers.length === 0 ? "ALL_REACTIONS"
            : triggers.length > 0 ? triggers.join(", ") : "ALL",
      content,
      specific_media_id: selectedPostIds?.join(",") || null,
    }

    try {
      const res = await fetch("/api/automations", {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEditing ? { ...payload, id: editRule!.id } : payload),
      })
      if (res.ok) {
        toast.success(isEditing ? "Automation updated" : "Automation is live")
        onSuccess()
      } else {
        toast.error((await res.json()).error || "Could not save. Try again.")
      }
    } catch {
      toast.error("Network error")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={cn("workflow-builder space-y-4", step === 1 && replyMode !== "public_only" ? "max-w-5xl" : "max-w-3xl")}>
      <ol aria-label="Automation steps" className="grid max-w-3xl grid-cols-3 gap-1 rounded-2xl border border-border bg-card p-1">
        {STEPS.map((item, i) => <li key={item.key}>
          <button type="button" aria-current={step === i ? "step" : undefined}
            disabled={saving || (i > step && !stepValid.slice(0, i).every(Boolean))} onClick={() => goToStep(i)}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-1 text-sm text-muted-foreground aria-[current=step]:bg-accent aria-[current=step]:font-semibold aria-[current=step]:text-foreground disabled:opacity-65">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-background text-xs tabular-nums" aria-hidden="true">{i < step ? <Check className="size-3.5" /> : i + 1}</span>
            {item.label}
          </button>
        </li>)}
      </ol>
      <div className={cn("grid items-start gap-4", step === 1 && replyMode !== "public_only" && "xl:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]")}>
        {/* ── LEFT: Config Form ── */}
        <div className={cn(styles.panel, "space-y-5")}>
          {/* ===== STEP 1: TRIGGER ===== */}
          {step === 0 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-2 duration-300">
              <StepHeader
                headingRef={stepHeading}
                title={triggerSource === "comment" ? "Choose posts and reels" : triggerSource === "dm" ? "Choose what to match" : "Choose a story interaction"}
              />

              {triggerSource === "story" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 min-[430px]:grid-cols-3 gap-2">
                    {([
                      { key: "mention" as const, icon: <AtSign className="w-5 h-5" />, label: "Mentions me", desc: "Tagged in a story" },
                      { key: "reaction" as const, icon: <Heart className="w-5 h-5" />, label: "Reacts", desc: "Sends emoji reaction" },
                      { key: "reply" as const, icon: <MessageSquare className="w-5 h-5" />, label: "Replies", desc: "Text reply to story" },
                    ]).map(({ key, icon, label, desc }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStoryTriggerType(key)}
                        aria-pressed={storyTriggerType === key}
                        className="flex items-center gap-3 rounded-xl border border-border p-3 text-left text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground min-[430px]:items-start min-[430px]:flex-col"
                      >
                        <span className={storyTriggerType === key ? "text-foreground" : "text-muted-foreground"}>{icon}</span>
                        <div>
                          <p className="text-sm font-medium">{label}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {triggerSource === "comment" && (
                <div className="space-y-3">
                  <button type="button" onClick={() => setSelectedPostIds([])} aria-pressed={selectedPostIds?.length === 0}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border px-3 text-left text-sm font-medium hover:text-foreground aria-pressed:border-muted-foreground aria-pressed:bg-muted">
                    <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1">All posts and reels</span>
                    {selectedPostIds?.length === 0 && <Check className="size-4" aria-hidden="true" />}
                  </button>
                  {!!selectedPostIds?.length && (
                    <ul className="flex flex-wrap gap-2" aria-label="Selected posts and reels">
                      {selectedPostIds.map(id => (
                        <li key={id}>
                          <button type="button" onClick={() => togglePost(id)}
                            className="max-w-52 truncate rounded-full bg-muted px-3 py-1.5 text-xs hover:underline"
                            aria-label={`Remove selected post ${id}`}>
                            {reels.find(reel => reel.id === id)?.caption || `Post ${id}`} ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {loadingReels ? <p role="status" className="text-sm text-muted-foreground">Loading posts and reels…</p>
                    : mediaError ? <p role="alert" className="text-sm text-muted-foreground">Posts and reels couldn’t load. <button type="button" className="underline underline-offset-4" onClick={() => setMediaAttempt(value => value + 1)}>Try again</button></p>
                    : reels.length > 0 && <>
                      <FieldLabel>Or select specific posts</FieldLabel>
                      <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto px-1 py-1 sm:grid-cols-4 sm:gap-3">
                        {reels.map(reel => {
                          const isSelected = selectedPostIds?.includes(reel.id) ?? false
                          return (
                            <button key={reel.id} type="button" onClick={() => togglePost(reel.id)} aria-pressed={isSelected}
                              aria-label={reel.caption || `Select post ${reel.id}`}
                              disabled={!isSelected && selectedPostIds?.length === MAX_AUTOMATION_POSTS}
                              className="relative isolate aspect-square overflow-hidden rounded-xl bg-muted disabled:opacity-50 aria-pressed:inset-ring-2 aria-pressed:inset-ring-foreground">
                              {reel.image_url
                                ? <img src={reel.image_url} alt="" loading="lazy" className="absolute inset-0 -z-10 size-full object-cover" />
                                : <Film className="absolute inset-0 m-auto size-5 text-muted-foreground" aria-hidden="true" />}
                              {isSelected && <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
                                <Check className="size-4" aria-hidden="true" />
                              </span>}
                              <span className="absolute inset-x-0 bottom-0 truncate bg-black/75 px-2 py-1.5 text-left text-xs text-white">
                                {reel.caption || (reel.media_type === "VIDEO" ? "Reel" : "Post")}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </>}
                </div>
              )}

              {/* Configure keywords only after selection (for Comment triggers) or always for others */}
              {(triggerSource !== "comment" || hasSelectedReelOption) && (
                <div className="space-y-4">
                  {triggerSource === "comment" ? (
                    <div className="space-y-2">
                      <FieldLabel>Keywords to match</FieldLabel>
                      <p className="text-sm text-muted-foreground">Leave empty to match every comment.</p>
                      <TagInput
                        label="Keywords to match"
                        value={triggers}
                        onChange={setTriggers}
                        placeholder="type keyword, press Enter (e.g. guide)"
                      />
                    </div>
                  ) : needsKeywords ? (
                    <div className="space-y-2">
                      <FieldLabel>
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Reactions to match"
                          : "Keywords"}
                      </FieldLabel>
                      <TagInput
                        label={triggerSource === "story" && storyTriggerType === "reaction" ? "Reactions to match" : "Keywords"}
                        value={triggers}
                        onChange={setTriggers}
                        placeholder={
                          triggerSource === "story" && storyTriggerType === "reaction" ? "e.g. ❤️, 🔥, 👍" : "type keyword, press Enter (e.g. price)"
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Enter an emoji, or * to match any reaction."
                          : "Matches whole words or phrases. Enter * to match any message."}
                      </p>
                    </div>
                  ) : null}

                  {triggerSource === "comment" && triggers.length > 0 && (
                    <ToggleRow
                      icon={<MessageSquare className="w-5 h-5" />}
                      title="Check replies to comments"
                      sub="Normally only primary post comments trigger replies"
                      on={includeReplies}
                      onToggle={() => setIncludeReplies(!includeReplies)}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===== STEP 2: RESPONSE ===== */}
          {step === 1 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-2 duration-300">
              <StepHeader headingRef={stepHeading} title="Write a reply" />

              {triggerSource === "comment" && (
                <div className="space-y-2">
                  <FieldLabel>Where to reply</FieldLabel>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { key: "both" as const, label: "Reply + DM" },
                      { key: "public_only" as const, label: "Reply only" },
                      { key: "dm_only" as const, label: "DM only" },
                    ]).map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReplyMode(key)}
                          aria-pressed={replyMode === key}
                          className="min-h-11 rounded-xl border border-border px-2 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {triggerSource === "comment" && replyMode !== "dm_only" && (
                <div className="space-y-2">
                  <FieldLabel>Public reply variations</FieldLabel>
                  <p className="text-xs text-muted-foreground">Add multiple replies to rotate between them.</p>
                  <TagInput label="Public reply variations" value={publicReplies} onChange={setPublicReplies} placeholder={'e.g. "Sent you a DM!", "Check your inbox!"'} />
                </div>
              )}

              {replyMode !== "public_only" && (
                <div className="space-y-5 pt-2">
                  <div className="space-y-2">
                    <FieldLabel>Message format</FieldLabel>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {([
                        { key: "text" as const, icon: <MessageCircle className="size-4 shrink-0" />, label: "Text" },
                        { key: "buttons" as const, icon: <Link2 className="size-4 shrink-0" />, label: "Text + buttons" },
                        { key: "card" as const, icon: <Link2 className="size-4 shrink-0" />, label: "Card / link" },
                        { key: "media" as const, icon: <ImageIcon className="size-4 shrink-0" />, label: "Media" },
                      ]).map(({ key, icon, label }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setType(key)}
                          aria-pressed={type === key}
                          className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
                        >
                          {icon}
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(type === "text" || type === "buttons") && (
                    <div className="space-y-2">
                      <label htmlFor="automation-message" className="text-sm font-medium">Message text</label>
                      <textarea
                        id="automation-message"
                        value={messageText}
                        onChange={(e) => setMessageText(e.target.value)}
                        rows={5}
                        maxLength={type === "buttons" ? 640 : 1000}
                        className="w-full resize-y rounded-xl border border-input bg-background px-3 py-3 text-sm text-foreground placeholder:text-muted-foreground"
                        placeholder="Type the message to send in DMs..."
                      />
                      <p className={`font-mono-ui text-[10px] text-right ${buttonMessageTooLong ? "text-red-400" : "text-muted-foreground"}`}>
                        {messageText.length}/{type === "buttons" ? 640 : 1000}
                      </p>
                    </div>
                  )}

                  {(type === "card" || type === "buttons") && (
                    <div className="space-y-4">
                      {type === "card" && (
                        <div className="space-y-3">
                          <FieldLabel>Card configuration</FieldLabel>
                          <TextField value={cardTitle} onChange={setCardTitle} placeholder="Card main title" />
                          <TextField value={cardSubtitle} onChange={setCardSubtitle} placeholder="Subtitle description (optional)" />
                          <TextField value={cardImage} onChange={setCardImage} placeholder="Cover image URL (optional)" />
                        </div>
                      )}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between border-b border-border pb-2">
                          <FieldLabel>Interactive buttons ({buttons.length}/3)</FieldLabel>
                          <button type="button" onClick={addButton} disabled={buttons.length >= 3}
                            className="font-mono-ui text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 flex items-center gap-1 transition-colors">
                            <Plus className="w-3 h-3" /> Add button
                          </button>
                        </div>
                        {buttons.map((btn) => (
                          <div key={btn.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border p-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
                            <input
                              value={btn.title}
                              onChange={(e) => updateButton(btn.id, "title", e.target.value)}
                              aria-label="Button label"
                              maxLength={type === "buttons" ? 20 : undefined}
                              className="h-9 min-w-0 rounded-lg border border-border bg-background px-2 text-sm placeholder:text-muted-foreground"
                              placeholder="Button label"
                            />
                            <select
                              value={btn.type}
                              onChange={(e) => updateButton(btn.id, "type", e.target.value)}
                              aria-label="Button action"
                              className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                            >
                              <option value="web_url">Open link</option>
                              <option value="postback">Trigger automation</option>
                            </select>
                            <input
                              value={btn.type === "web_url" ? btn.url : btn.payload}
                              onChange={(e) => updateButton(btn.id, btn.type === "web_url" ? "url" : "payload", e.target.value)}
                              aria-label={btn.type === "web_url" ? "Button URL" : "Trigger keyword"}
                              maxLength={btn.type === "postback" && type === "buttons" ? 1000 : undefined}
                              className="h-9 min-w-0 rounded-lg border border-border bg-background px-2 text-sm placeholder:text-muted-foreground"
                              placeholder={btn.type === "web_url" ? "https://link" : "flow_keyword"}
                            />
                            <button type="button" aria-label="Remove button" onClick={() => removeButton(btn.id)} className="text-muted-foreground hover:text-red-400 p-1.5 transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {type === "media" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <FieldLabel>Select File Type</FieldLabel>
                        <div className="grid grid-cols-3 gap-2">
                          {(["image", "video", "audio"] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setMediaType(m)}
                              aria-pressed={mediaType === m}
                              className="min-h-11 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
                            >
                              {m === "image" ? "Photo" : m === "video" ? "Video" : "Audio"}
                            </button>
                          ))}
                        </div>
                      </div>
                      <TextField value={mediaUrl} onChange={setMediaUrl} placeholder="Link to public media file (e.g. mp4, jpg)" />
                      <TextField value={messageText} onChange={setMessageText} placeholder="Optional caption message to send after..." />
                    </div>
                  )}

                  {(type === "text" || type === "media") && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <FieldLabel>Quick replies ({quickReplies.length}/4)</FieldLabel>
                        <button type="button" onClick={addQuickReply} disabled={quickReplies.length >= 4}
                          className="font-mono-ui text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 flex items-center gap-1 transition-colors">
                          <Plus className="w-3 h-3" /> Add reply
                        </button>
                      </div>
                      {quickReplies.length > 0 && (
                        <div className="space-y-2">
                          {quickReplies.map((q) => (
                            <div key={q.id} className="flex gap-2 items-center">
                              <input
                                value={q.title}
                                aria-label="Quick reply label"
                                onChange={(e) => updateQuickReply(q.id, e.target.value)}
                                maxLength={20}
                                className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm placeholder:text-muted-foreground"
                                placeholder='e.g. "Send Details!"'
                              />
                              <button type="button" aria-label="Remove quick reply" onClick={() => removeQuickReply(q.id)} className="rounded-lg p-2 text-muted-foreground hover:text-destructive">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===== STEP 3: SETTINGS ===== */}
          {step === 2 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-2 duration-300">
              <StepHeader
                headingRef={stepHeading}
                title="Review automation"
              />

              <label className="block space-y-2 text-sm font-medium">
                <span>Automation name</span>
                <TextField value={name} onChange={setName} placeholder='e.g. "Send the free guide"' />
              </label>

              <div className="space-y-1 rounded-xl bg-muted p-4">
                <p className="text-sm font-medium">What will happen</p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  When {summary.who}, we will {summary.what}.
                </p>
              </div>
              <details className="space-y-3">
                <summary className="w-fit cursor-pointer rounded-md py-1 text-sm font-medium">Delivery options</summary>
                <ToggleRow icon={<Lock className="w-5 h-5" />} title="Require a follow" sub="Ask people to follow before sending the reply." on={checkFollow} onToggle={() => setCheckFollow(!checkFollow)} />
                {checkFollow && replyMode !== "public_only" && (
                  <div className="space-y-4 rounded-2xl border border-border p-4">
                    <label className="block space-y-2 text-xs font-medium">
                      <span>First follow prompt</span>
                      <textarea value={gateText} onChange={(e) => setGateText(e.target.value)} rows={3} maxLength={640}
                        placeholder="Leave blank for the default prompt"
                        className="block w-full rounded-xl border border-border bg-transparent p-3 text-sm" />
                    </label>
                    <label className="block space-y-2 text-xs font-medium">
                      <span>Prompt after an unsuccessful follow check</span>
                      <textarea value={notFollowText} onChange={(e) => setNotFollowText(e.target.value)} rows={3} maxLength={640}
                        placeholder="Leave blank for the default retry prompt"
                        className="block w-full rounded-xl border border-border bg-transparent p-3 text-sm" />
                    </label>
                    <p className="text-xs text-muted-foreground">Use {"{username}"} to insert your Instagram username.</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-2 text-xs font-medium">
                        <span>Unlock button label</span>
                        <TextField value={gateButtonLabel} onChange={setGateButtonLabel} placeholder="I Followed! ✅" maxLength={20} />
                      </label>
                      {gateShowLink && (
                        <label className="space-y-2 text-xs font-medium">
                          <span>Profile button label</span>
                          <TextField value={gateLinkLabel} onChange={setGateLinkLabel} placeholder="Follow" maxLength={20} />
                        </label>
                      )}
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={gateShowLink} onChange={(e) => setGateShowLink(e.target.checked)} />
                      Show a button linking to my profile
                    </label>
                  </div>
                )}
                <ToggleRow icon={<Eye className="w-5 h-5" />} title="Show typing indicator" sub="Show a typing bubble before the reply." on={typingIndicator} onToggle={() => setTypingIndicator(!typingIndicator)} />
                
                <label className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center border border-border">
                      <Timer className="w-4.5 h-4.5 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">Delivery delay</p>
                    </div>
                  </div>
                  <select
                    value={delaySeconds}
                    onChange={(e) => setDelaySeconds(Number(e.target.value))}
                    className="min-h-10 cursor-pointer rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value={0}>Send immediately</option>
                    <option value={3}>3s delay</option>
                    <option value={5}>5s delay</option>
                    <option value={10}>10s delay</option>
                    <option value={30}>30s delay</option>
                  </select>
                </label>
              </details>
            </div>
          )}

          {/* ── Wizard Foot Navigation ── */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => goToStep(step - 1)}
                disabled={saving}
                className="flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="w-4 h-4" />
                Back
              </button>
            ) : <div />}

            {validationHint && <p className="order-last w-full text-xs text-muted-foreground sm:order-none sm:w-auto">{validationHint}</p>}
            {step < 2 ? (
              <button
                type="button"
                onClick={() => { if (stepValid[step]) goToStep(step + 1) }}
                disabled={!stepValid[step]}
                className={cn(styles.primary, "ml-auto disabled:cursor-not-allowed disabled:opacity-45")}
              >
                Continue
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSave || saving}
                className={cn(styles.primary, "ml-auto disabled:cursor-not-allowed disabled:opacity-45")}
              >
                {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
                {saving ? "Saving..." : isEditing ? "Save automation" : "Publish automation"}
              </button>
            )}
          </div>
        </div>

        {step === 1 && replyMode !== "public_only" && (
          <aside className={cn(styles.panel, "min-w-0 xl:sticky xl:top-6")} aria-label="Direct message preview">
            <h2 className="mb-4 text-sm font-semibold">DM preview</h2>
            <div className="space-y-3 rounded-2xl bg-background p-3 text-sm">
              <p className="w-fit max-w-full break-words rounded-2xl rounded-bl-sm bg-muted px-3 py-2">{incomingMsg(triggerSource, triggers)}</p>
              {typingIndicator && <p className="text-right text-xs text-muted-foreground">Typing…</p>}
              {hasDMContent(type, messageText, cardTitle, mediaUrl) ? (
                <div className="ml-auto w-fit min-w-0 max-w-full overflow-hidden rounded-2xl rounded-br-sm bg-primary text-primary-foreground">
                  {type === "card" && cardImage.startsWith("http") && <img src={cardImage} alt="" loading="lazy" className="max-h-44 w-full object-cover" />}
                  {type === "media" && mediaType === "image" && mediaUrl.startsWith("http") && <img src={mediaUrl} alt="" loading="lazy" className="max-h-44 w-full object-cover" />}
                  <div className="space-y-1 whitespace-pre-wrap break-words px-3 py-2">
                    {type === "card" ? <><p className="font-semibold">{cardTitle}</p>{cardSubtitle && <p className="text-xs">{cardSubtitle}</p>}</>
                      : <>{type === "media" && <p className="text-xs capitalize">{mediaType} attachment</p>}{messageText && <p>{messageText}</p>}</>}
                  </div>
                  {(type === "buttons" || type === "card") && buttons.filter(button => button.title.trim()).map(button => (
                    <p key={button.id} className="border-t border-current/20 px-3 py-2 text-center text-xs font-medium break-words">{button.title}</p>
                  ))}
                </div>
              ) : <p className="px-2 text-right text-xs text-muted-foreground">Your reply will appear here.</p>}
              {(type === "text" || type === "media") && quickReplies.some(reply => reply.title.trim()) && (
                <div className="flex flex-wrap justify-end gap-1.5">
                  {quickReplies.filter(reply => reply.title.trim()).map(reply => (
                    <span key={reply.id} className="max-w-full break-words rounded-full border border-border px-3 py-1 text-xs">{reply.title}</span>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   Helper renders & string parsers
   ============================================================ */

function incomingMsg(triggerSource: string, triggers: string[]): string {
  const primaryKw = triggers.length > 0 ? triggers[0] : null
  if (triggerSource === "comment") {
    return primaryKw ? `Commented "${primaryKw}"` : "Commented on post"
  }
  if (triggerSource === "story") {
    return "Interacted with your Story"
  }
  return primaryKw ? `DMed keyword "${primaryKw}"` : "Sent you a message"
}

function getButtonLink(value?: string): string | undefined {
  const input = value?.trim()
  if (!input) return undefined
  const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`
  try {
    const parsed = new URL(url)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href
  } catch {
    return undefined
  }
}

function hasDMContent(type: string, messageText: string, cardTitle: string, mediaUrl: string): boolean {
  if ((type === "text" || type === "buttons") && messageText.trim().length > 0) return true
  if (type === "card" && cardTitle.trim().length > 0) return true
  if (type === "media" && mediaUrl.trim().length > 0) return true
  return false
}

function StepHeader({ title, headingRef }: { title: string; headingRef: Ref<HTMLHeadingElement> }) {
  return <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold tracking-tight">{title}</h2>
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-sm font-medium text-foreground">{children}</p>
}

function TextField({ value, onChange, placeholder, maxLength }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      maxLength={maxLength}
      className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground"
    />
  )
}

function ToggleRow({
  icon, title, sub, on, onToggle,
}: {
  icon: React.ReactNode
  title: string
  sub: string
  on: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      className={`w-full p-4 rounded-xl border text-left flex items-center gap-3.5 transition-colors bg-card ${
        on ? "border-foreground bg-accent" : "border-border hover:border-foreground"
      }`}
    >
      <span className={on ? "text-foreground" : "text-muted-foreground"}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground mt-0.5 leading-relaxed">{sub}</span>
      </span>
      <span className={`w-10 h-5.5 rounded-full relative transition-colors shrink-0 ${on ? "bg-primary" : "bg-muted"}`}>
        <span className={`absolute top-0.5 w-4.5 h-4.5 rounded-full bg-card transition-all ${on ? "left-[20px]" : "left-0.5"}`} />
      </span>
    </button>
  )
}
