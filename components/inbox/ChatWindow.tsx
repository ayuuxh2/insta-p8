"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { ArrowLeft, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { parseContent } from "@/lib/automation-matching"
import { cn } from "@/lib/utils"
import type { Automation } from "@/lib/types"
import type { Conversation, Message } from "@/types/db"
import styles from "@/app/dashboard/dashboard.module.css"

const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const confirmationError = "Could not confirm the reply. Check the conversation on Instagram before sending again."

export function ChatWindow({ conversation, onBack, onSent }: {
  conversation: Conversation
  onBack: () => void
  onSent: (timestamp: string) => void
}) {
  const { userId, needsReconnect, sendingPaused } = useDashboardSession()
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [attempt, setAttempt] = useState(0)
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [repliesOpen, setRepliesOpen] = useState(false)
  const insertedReply = useRef(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { id: conversationId, recipient_id: recipientId, recipient_username: username } = conversation
  const recipientName = username ? "@" + username : "Instagram contact"
  const today = new Date().toDateString()

  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/inbox/messages?" + new URLSearchParams({ conversationId }), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Messages unavailable")
        const data: unknown = await response.json()
        if (!Array.isArray(data)) throw new Error("Invalid messages response")
        if (!controller.signal.aborted) {
          setMessages(data)
          setStatus("ready")
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error") })
    return () => controller.abort()
  }, [conversationId, attempt])

  useEffect(() => {
    const panel = scroller.current
    if (panel) panel.scrollTop = panel.scrollHeight
  }, [messages])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = draft.trim()
    if (!message || !userId || !recipientId || sendingRef.current || status !== "ready" || needsReconnect || sendingPaused) return

    sendingRef.current = true
    setSending(true)
    try {
      const response = await fetch("/api/inbox/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, recipientId: String(recipientId), message }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || result?.success !== true) {
        toast.error(result?.error || confirmationError, response.status === 401 ? {
          action: { label: "Reconnect Instagram", onClick: () => { window.location.href = "/api/instagram/login" } },
        } : undefined)
        return
      }
      const timestamp = new Date().toISOString()
      const messageId = result.data?.message_id
      setMessages(current => [...current, {
        id: messageId ? "ig_out:" + userId + ":" + messageId : "accepted:" + timestamp,
        conversation_id: conversationId,
        user_id: userId,
        sender_id: userId,
        content: message,
        is_from_instagram: false,
        created_at: timestamp,
      }])
      setDraft("")
      onSent(timestamp)
    } catch {
      toast.error(confirmationError)
    } finally {
      sendingRef.current = false
      setSending(false)
      composer.current?.focus()
    }
  }

  return <section className="flex min-h-0 min-w-0 flex-col" aria-labelledby="inbox-contact">
    <header className="flex min-h-16 shrink-0 items-center gap-2.5 border-b border-border px-3 py-2 sm:px-5">
      <Button type="button" variant="outline" size="icon" onClick={onBack}
        aria-label="Back to conversations" className="size-11 shrink-0 rounded-full border-border bg-background lg:hidden">
        <ArrowLeft className="size-[18px]" aria-hidden="true" />
      </Button>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold" aria-hidden="true">
        {username?.slice(0, 2).toUpperCase() || "IG"}
      </span>
      <h2 id="inbox-contact" className="min-w-0 truncate text-sm font-semibold" title={recipientName}>{recipientName}</h2>
    </header>

    <div ref={scroller} role="log" aria-label="Messages" aria-busy={status === "loading"}
      className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-5">
      {status === "loading" ? <p role="status" className="py-4 text-center text-sm text-muted-foreground">Loading messages…</p>
        : status === "error" ? <div className="space-y-2 py-4 text-center text-sm text-muted-foreground">
          <p role="alert">Messages couldn’t load.</p>
          <button type="button" onClick={() => { setStatus("loading"); setAttempt(value => value + 1) }}
            className="underline underline-offset-4 hover:text-foreground">Try again</button>
        </div>
        : !messages.length ? <p className="py-4 text-center text-sm text-muted-foreground">No messages yet.</p>
        : messages.map((message, index) => {
          const time = new Date(message.created_at)
          const firstOfDay = index === 0 || new Date(messages[index - 1].created_at).toDateString() !== time.toDateString()
          const validTime = !Number.isNaN(time.getTime())
          const outgoing = !message.is_from_instagram
          return <div key={message.id}>
            {firstOfDay && validTime && <p className="mb-4 text-center text-xs font-medium text-muted-foreground">{time.toDateString() === today ? "Today" : dayLabel.format(time)}</p>}
            <div className={cn("flex", outgoing ? "justify-end" : "justify-start")}>
              <div className="max-w-[85%] min-w-0 sm:max-w-[75%]">
                <p className={cn("whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                  outgoing ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted")}>
                  <span className="sr-only">{outgoing ? "You: " : recipientName + ": "}</span>{message.content}
                </p>
                {validTime && <time dateTime={message.created_at} className={cn("mt-1 block px-1 text-xs text-muted-foreground", outgoing && "text-right")}>
                  {timeLabel.format(time)}
                </time>}
              </div>
            </div>
          </div>
        })}
    </div>

    {needsReconnect || sendingPaused ? <div className="shrink-0 border-t border-border px-4 py-3 text-sm text-muted-foreground">
      {needsReconnect
        ? <a href="/api/instagram/login" className="underline underline-offset-4">Reconnect Instagram to reply</a>
        : <>Sending is paused. <Link href="/dashboard/settings" className="underline underline-offset-4">Open Settings</Link></>}
    </div> : (
      <form onSubmit={send} className="shrink-0 border-t border-border p-2.5 sm:p-4">
        <div className="flex items-end gap-1.5 rounded-[1.45rem] border border-border bg-background p-1.5 focus-within:border-ring">
          <Popover open={repliesOpen} onOpenChange={setRepliesOpen}>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Insert a quick reply" title="Insert a quick reply"
                disabled={sending} className="size-10 shrink-0 rounded-full text-muted-foreground hover:text-foreground">
                <WorkspaceIcon name="workflow-square-01" className="size-[18px]" />
              </Button>
            </PopoverTrigger>
            {userId && <PopoverContent align="start" side="top" sideOffset={8} aria-label="Quick replies"
              className={cn(styles.palette, "w-[min(19rem,var(--radix-popover-content-available-width))] rounded-2xl bg-card p-3 text-foreground")}
              onCloseAutoFocus={event => {
                if (!insertedReply.current) return
                event.preventDefault()
                insertedReply.current = false
                composer.current?.focus()
              }}>
              <QuickReplies userId={userId} onInsert={text => {
                setDraft(current => current.trim() ? current.trimEnd() + "\n" + text : text)
                insertedReply.current = true
                setRepliesOpen(false)
              }} />
            </PopoverContent>}
          </Popover>
          <textarea ref={composer} rows={1} aria-label="Reply on Instagram" placeholder="Write a reply…" enterKeyHint="send"
            value={draft} onChange={event => setDraft(event.target.value)} readOnly={sending}
            onKeyDown={event => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
            className="min-h-10 max-h-32 min-w-0 flex-1 resize-none rounded-xl bg-transparent px-2 py-2.5 text-sm field-sizing-content placeholder:text-muted-foreground focus-visible:outline-none" />
          <Button type="submit" size="icon" aria-label={sending ? "Sending message" : "Send message"}
            disabled={sending || !draft.trim() || status !== "ready"} className="size-10 shrink-0 rounded-full">
            {sending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <WorkspaceIcon name="sent" className="size-[18px]" />}
          </Button>
        </div>
      </form>
    )}
  </section>
}

function QuickReplies({ userId, onInsert }: { userId: string; onInsert: (text: string) => void }) {
  const [replies, setReplies] = useState<Array<{ id: string; name: string; text: string }> | null | undefined>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/automations?" + new URLSearchParams({ userId }), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Quick replies unavailable")
        const data: unknown = await response.json()
        if (!Array.isArray(data)) throw new Error("Invalid automation response")
        if (controller.signal.aborted) return
        setReplies((data as Automation[]).flatMap(rule => {
          const content = parseContent(rule.response_content)
          const message = content.text_buttons?.text || content.message
          const text = typeof message === "string" ? message.trim() : ""
          return text && content.reply_mode !== "public_only" ? [{ id: rule.id, name: rule.name, text }] : []
        }))
      })
      .catch(() => { if (!controller.signal.aborted) setReplies(null) })
    return () => controller.abort()
  }, [userId, attempt])

  return <>
    <h3 className="px-1 text-sm font-semibold">Quick replies</h3>
    {replies === undefined ? <p role="status" className="px-1 pt-2 text-sm text-muted-foreground">Loading replies…</p>
      : replies === null ? <p role="alert" className="px-1 pt-2 text-sm text-muted-foreground">
        Quick replies couldn’t load. <button type="button" className="underline" onClick={() => { setReplies(undefined); setAttempt(value => value + 1) }}>Try again</button>
      </p>
      : replies.length === 0 ? <p className="px-1 pt-2 text-sm text-muted-foreground">No automation reply text available.</p>
      : <ul className="mt-2 max-h-56 divide-y divide-border overflow-y-auto px-1">
        {replies.map(reply => <li key={reply.id}>
          <button type="button" onClick={() => onInsert(reply.text)} className="group block w-full min-w-0 rounded-lg py-2 text-left">
            <span className="block truncate text-sm font-medium underline-offset-4 group-hover:underline">{reply.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{reply.text}</span>
          </button>
        </li>)}
      </ul>}
  </>
}
