"use client"

import { useState } from "react"
import Link from "next/link"
import { Search } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Conversation } from "@/types/db"

const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

export function ConversationList({ conversations, selectedId, onRetry }: {
  conversations: Conversation[] | null | undefined
  selectedId?: string
  onRetry: () => void
}) {
  const [search, setSearch] = useState("")
  const keyword = search.trim().replace(/^@/, "").toLowerCase()
  const matches = conversations?.filter(thread => (thread.recipient_username ?? "").toLowerCase().includes(keyword))
  const today = new Date().toDateString()

  return <section className="flex h-full min-h-0 flex-col" aria-label="Conversations">
    <div className="relative mx-3 mb-2 mt-3 sm:mx-4 sm:mt-4">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input type="search" aria-label="Search usernames" placeholder="Search usernames" value={search}
        onChange={event => setSearch(event.target.value)}
        className="min-h-11 w-full rounded-full border border-border bg-background pl-9 pr-3 text-sm placeholder:text-muted-foreground" />
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:px-4">
      {conversations === undefined ? <p role="status" className="px-2 py-4 text-sm text-muted-foreground">Loading conversations…</p>
        : conversations === null ? <div className="space-y-2 px-2 py-4 text-sm text-muted-foreground">
          <p role="alert">Inbox couldn’t load.</p>
          <button type="button" onClick={onRetry} className="underline underline-offset-4 hover:text-foreground">Try again</button>
        </div>
        : matches?.length ? <ul className="divide-y divide-border" aria-label="Instagram conversations">
          {matches.map(conversation => {
            const time = new Date(conversation.last_message_at)
            const name = conversation.recipient_username ? "@" + conversation.recipient_username : "Instagram contact"
            return <li key={conversation.id} className="py-1">
              <Link href={{ pathname: "/dashboard/inbox", query: { conversation: conversation.id } }} scroll={false}
                aria-current={selectedId === conversation.id ? "page" : undefined}
                className={cn("group flex min-h-[3.4rem] items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm",
                  selectedId === conversation.id && "bg-accent")}>
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
                  {conversation.recipient_username?.slice(0, 2).toUpperCase() || "IG"}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium underline-offset-4 group-hover:underline" title={name}>{name}</span>
                {!Number.isNaN(time.getTime()) && <time className="shrink-0 text-xs text-muted-foreground" dateTime={conversation.last_message_at}>
                  {time.toDateString() === today ? timeLabel.format(time) : dayLabel.format(time)}
                </time>}
              </Link>
            </li>
          })}
        </ul> : <div className="space-y-2 px-2 py-4 text-sm text-muted-foreground">
          <p role="status">{keyword ? "No matching conversations." : "No conversations yet."}</p>
          {keyword && <button type="button" onClick={() => setSearch("")} className="underline underline-offset-4 hover:text-foreground">Clear search</button>}
        </div>}
    </div>
  </section>
}
