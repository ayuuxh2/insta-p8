"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { Copy, Pause, Pencil, Play, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { PastComments } from "@/components/dashboard/PastComments"
import { automationTriggers } from "@/components/dashboard/automation-triggers"
import type { Automation } from "@/lib/types"
import { automationPostIds } from "@/lib/automation-posts"
import { parseContent } from "@/lib/automation-matching"
import { cn } from "@/lib/utils"
import styles from "@/app/dashboard/dashboard.module.css"

interface AutomationListProps {
  automations: Automation[]
  userId: string
  onSaved: (rule: Automation) => void
  onDeleted: (id: string) => void
}

export function AutomationList({ automations, userId, onSaved, onDeleted }: AutomationListProps) {
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({})
  const hasSelectedPosts = automations.some(rule => automationPostIds(rule.specific_media_id).length > 0)

  useEffect(() => {
    if (!hasSelectedPosts) return
    const controller = new AbortController()
    fetch("/api/instagram/media?" + new URLSearchParams({ userId }), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const { data } = await response.json()
        if (!Array.isArray(data) || controller.signal.aborted) return
        const media = data as Array<{ id: string; image_url?: string }>
        setMediaMap(Object.fromEntries(media.flatMap(item => item.image_url ? [[item.id, item.image_url]] : [])))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [userId, hasSelectedPosts])

  return <ul className="divide-y divide-border" aria-label="Automation rules">
    {automations.map(rule => {
      const posts = automationPostIds(rule.specific_media_id)
      const thumbnail = posts.map(id => mediaMap[id]).find(Boolean)
      return <AutomationRow key={rule.id} rule={rule} posts={posts} thumbnail={thumbnail} onSaved={onSaved} onDeleted={onDeleted} />
    })}
  </ul>
}

const actionMessages = {
  pause: ["Automation paused", "Could not pause this automation"],
  resume: ["Automation resumed", "Could not resume this automation"],
  duplicate: ["Paused copy created", "Could not duplicate this automation"],
  delete: ["Automation deleted", "Could not delete this automation"],
} as const

function AutomationRow({ rule, posts, thumbnail, onSaved, onDeleted }: {
  rule: Automation
  posts: string[]
  thumbnail?: string
  onSaved: AutomationListProps["onSaved"]
  onDeleted: AutomationListProps["onDeleted"]
}) {
  const [confirming, setConfirming] = useState(false)
  const [showPastComments, setShowPastComments] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const commentsHeading = useRef<HTMLHeadingElement>(null)
  const focusComments = useRef(false)
  const source = automationTriggers[rule.trigger_source] ?? automationTriggers.comment
  const isActive = rule.is_active !== false
  const editHref = "/dashboard/automations?edit=" + encodeURIComponent(rule.id)
  const keywords = rule.trigger_type === "keyword"
    ? rule.trigger_value.split(",").map(keyword => keyword.trim()).filter(keyword => keyword && keyword !== "*")
    : []
  const description = [
    source.label,
    ...(rule.trigger_source === "comment" ? [posts.length ? `${posts.length} selected ${posts.length === 1 ? "post" : "posts"}` : "All posts and reels"] : []),
    ...(keywords.length ? [keywords.slice(0, 2).join(", ") + (keywords.length > 2 ? ` +${keywords.length - 2}` : "")] : []),
  ].join(" · ")
  const canReviewComments = isActive && posts.length > 0 && rule.trigger_source === "comment"
    && rule.trigger_type === "keyword" && parseContent(rule.response_content).reply_mode !== "public_only"

  async function changeRule(action: keyof typeof actionMessages) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    const [success, failure] = actionMessages[action]
    try {
      if (action === "delete") {
        const response = await fetch("/api/automations?" + new URLSearchParams({ id: rule.id }), { method: "DELETE" })
        if (!response.ok) throw new Error(failure)
        setConfirming(false)
        onDeleted(rule.id)
      } else {
        const changes = action === "duplicate" ? { action } : { is_active: action === "resume" }
        const response = await fetch("/api/automations", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: rule.id, ...changes }),
        })
        if (!response.ok) throw new Error(failure)
        onSaved(await response.json())
      }
      toast.success(success)
    } catch {
      toast.error(failure)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return <li aria-busy={pending}>
    <div className="grid min-h-[4.5rem] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-2 sm:gap-4 sm:px-5">
      <Link href={editHref} className={cn(styles.row, "w-full px-0 py-0")} aria-label={`Edit ${rule.name}`}>
        <span className={cn(styles.iconTile, "overflow-hidden")}>
          {thumbnail ? <img alt="" src={thumbnail} loading="lazy" className="size-full object-cover" />
            : <WorkspaceIcon name={source.icon} className="size-[18px]" />}
        </span>
        <span className={styles.rowText}>
          <strong title={rule.name}>{rule.name}</strong>
          <small title={description}>{description}</small>
        </span>
      </Link>
      <span className={styles.status} data-active={isActive}>{isActive ? "Active" : "Paused"}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={menuButton} type="button" variant="ghost" size="icon"
            className="size-11 rounded-full text-muted-foreground hover:bg-transparent hover:text-foreground"
            aria-label={`Actions for ${rule.name}`} disabled={pending}>
            <WorkspaceIcon name="more-horizontal" className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={cn(styles.palette, "rounded-xl bg-card p-1.5 text-foreground")}
          onCloseAutoFocus={event => {
            if (confirming) event.preventDefault()
            if (focusComments.current) {
              event.preventDefault()
              commentsHeading.current?.focus()
              focusComments.current = false
            }
          }}>
          <DropdownMenuItem asChild><Link href={editHref}><Pencil aria-hidden="true" />Edit</Link></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void changeRule(isActive ? "pause" : "resume")}>
            {isActive ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {isActive ? "Pause" : "Resume"}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void changeRule("duplicate")}><Copy aria-hidden="true" />Duplicate</DropdownMenuItem>
          {canReviewComments && <DropdownMenuItem onSelect={() => {
            focusComments.current = true
            setShowPastComments(true)
          }}>
            <WorkspaceIcon name="message-01" className="size-4" />Review past comments
          </DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}><Trash2 aria-hidden="true" />Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {showPastComments && canReviewComments && <section className="space-y-2 px-3 pb-4 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <h2 ref={commentsHeading} tabIndex={-1} className="text-sm font-semibold">Past comments</h2>
        <Button type="button" variant="ghost" className="rounded-full" onClick={() => {
          setShowPastComments(false)
          menuButton.current?.focus()
        }}>Close</Button>
      </div>
      <PastComments key={posts.join(",")} ruleId={rule.id} posts={posts} />
    </section>}
    <AlertDialog open={confirming} onOpenChange={open => { if (!busy.current) setConfirming(open) }}>
      <AlertDialogContent className={cn(styles.palette, "rounded-2xl bg-card text-foreground")}
        onCloseAutoFocus={event => { event.preventDefault(); menuButton.current?.focus() }}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete automation?</AlertDialogTitle>
          <AlertDialogDescription>“{rule.name}” will stop running and be permanently removed.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-full" disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" className="rounded-full" disabled={pending} onClick={() => void changeRule("delete")}>
            {pending ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </li>
}
