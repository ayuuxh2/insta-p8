"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { ConversationList } from "@/components/inbox/ConversationList"
import { ChatWindow } from "@/components/inbox/ChatWindow"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { cn } from "@/lib/utils"
import type { Conversation } from "@/types/db"
import styles from "../dashboard.module.css"

const path = "/dashboard/inbox"

export default function InboxPage() {
  return <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading inbox…</p>}><InboxWorkspace /></Suspense>
}

function InboxWorkspace() {
  const { userId } = useDashboardSession()
  const router = useRouter()
  const selectedId = useSearchParams().get("conversation")
  const [conversations, setConversations] = useState<Conversation[] | null | undefined>()
  const [attempt, setAttempt] = useState(0)
  const selected = conversations?.find(conversation => conversation.id === selectedId)
  const unavailable = Boolean(selectedId && conversations && !selected)

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    fetch("/api/inbox/conversations?" + new URLSearchParams({ userId }), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Inbox unavailable")
        const data: unknown = await response.json()
        if (!Array.isArray(data)) throw new Error("Invalid inbox response")
        if (!controller.signal.aborted) setConversations(data)
      })
      .catch(() => { if (!controller.signal.aborted) setConversations(null) })
    return () => controller.abort()
  }, [userId, attempt])

  function retry() {
    setConversations(undefined)
    setAttempt(value => value + 1)
  }

  function moveToTop(id: string, timestamp: string) {
    setConversations(current => {
      const conversation = current?.find(thread => thread.id === id)
      if (!current || !conversation) return current
      return [{ ...conversation, last_message_at: timestamp }, ...current.filter(thread => thread.id !== id)]
    })
  }

  if (!userId) return null

  return <div className={cn(styles.page, styles.inboxPage)} data-conversation-open={Boolean(selected)}>
    <div className={cn(selected && "hidden lg:block")}>
      <DashboardPageHeader title="Inbox" />
    </div>
    {unavailable && <p role="status" className="mb-3 text-sm text-muted-foreground">That conversation is unavailable.</p>}
    <div className={styles.inboxGrid}>
      <div className={cn("min-h-0 min-w-0 lg:border-r lg:border-border", selected && "hidden lg:block")}>
        <ConversationList conversations={conversations} selectedId={selected?.id} onRetry={retry} />
      </div>
      {selected ? (
        <ChatWindow key={selected.id} conversation={selected}
          onBack={() => router.replace(path, { scroll: false })}
          onSent={timestamp => moveToTop(selected.id, timestamp)} />
      ) : (
        <div className="hidden min-w-0 place-items-center p-6 text-center lg:grid">
          <div className="space-y-3">
            <span className={cn(styles.iconTile, "mx-auto")}><WorkspaceIcon name="inbox" className="size-5" /></span>
            <h2 className="text-sm font-medium text-muted-foreground">Select a conversation</h2>
          </div>
        </div>
      )}
    </div>
  </div>
}
