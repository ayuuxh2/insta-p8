"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ChevronRight } from "lucide-react"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { AutomationList } from "@/components/dashboard/AutomationList"
import { CreateRuleForm } from "@/components/dashboard/CreateRuleForm"
import { automationTriggers } from "@/components/dashboard/automation-triggers"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import { cn } from "@/lib/utils"
import type { Automation } from "@/lib/types"
import styles from "../dashboard.module.css"

const path = "/dashboard/automations"
const triggerKeys = Object.keys(automationTriggers) as Automation["trigger_source"][]
const filterOptions = [
  { key: "all", label: "All" },
  ...triggerKeys.map(key => ({ key, label: automationTriggers[key].filter })),
] as const

export default function AutomationsPage() {
  return <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading automations…</p>}><AutomationsWorkspace /></Suspense>
}

function AutomationsWorkspace() {
  const { userId, needsReconnect } = useDashboardSession()
  const router = useRouter()
  const params = useSearchParams()
  const create = params.get("create")
  const editId = params.get("edit")
  const [rules, setRules] = useState<Automation[]>([])
  const [state, setState] = useState<"loading" | "ready" | "error" | "login">("loading")
  const [filter, setFilter] = useState<(typeof filterOptions)[number]["key"]>("all")
  const requestVersion = useRef(0)

  const refresh = useCallback(async () => {
    if (!userId) return
    const version = ++requestVersion.current
    try {
      const res = await fetch("/api/automations?" + new URLSearchParams({ userId }), { cache: "no-store" })
      if (res.status === 401) {
        if (version === requestVersion.current) setState("login")
        return
      }
      if (!res.ok) throw new Error("Automations unavailable")
      const data: unknown = await res.json()
      if (!Array.isArray(data)) throw new Error("Invalid automations response")
      if (version === requestVersion.current) {
        setRules(data)
        setState("ready")
      }
    } catch {
      if (version === requestVersion.current) setState("error")
    }
  }, [userId])

  useEffect(() => {
    void refresh()
    return () => { requestVersion.current++ }
  }, [refresh])

  const editing = editId ? rules.find(rule => rule.id === editId) : null
  const triggerKey = triggerKeys.find(key => key === (editId ? editing?.trigger_source : create))
  const composing = Boolean(editId || create)
  const visibleRules = filter === "all" ? rules : rules.filter(rule => rule.trigger_source === filter)
  const title = editId ? "Edit automation" : create ? "New automation" : "Automations"
  if (!userId) return null

  return <div className={styles.page}>
    <DashboardPageHeader title={title} description={editing?.name ?? (triggerKey ? automationTriggers[triggerKey].title : undefined)}>
      {composing ? (
        <Link href={path} aria-label="All automations" className="inline-flex size-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-medium text-muted-foreground hover:text-foreground sm:w-auto sm:px-4">
          <ArrowLeft className="size-4" aria-hidden="true" /><span className="hidden sm:inline">All automations</span>
        </Link>
      ) : !needsReconnect && state !== "login" && (
        <Link href={path + "?create=new"} className={cn(styles.primary, styles.compactPrimary)}><WorkspaceIcon name="add-01" />New automation</Link>
      )}
    </DashboardPageHeader>

    {state === "login" || (needsReconnect && composing) ? (
      <a href="/api/instagram/login" className={styles.primary}>Reconnect Instagram</a>
    ) : state === "error" && (!composing || editId) ? (
      <div role="alert" className={cn(styles.panel, "text-sm")}>
        Automations couldn’t load. <button onClick={() => { setState("loading"); void refresh() }} className="underline underline-offset-4">Try again</button>
      </div>
    ) : editId && state === "loading" ? (
      <p role="status" className="text-sm text-muted-foreground">Loading automation…</p>
    ) : editId && !editing ? (
      <p role="status" className="text-sm text-muted-foreground">This automation is unavailable.</p>
    ) : composing && triggerKey ? (
      <CreateRuleForm key={editId ?? triggerKey} userId={userId} triggerSource={triggerKey} editRule={editing}
        onSuccess={() => { setFilter("all"); void refresh(); router.replace(path) }} />
    ) : composing ? (
      <section className={cn(styles.panel, "max-w-2xl")} aria-labelledby="trigger-heading">
        <h2 id="trigger-heading" className="mb-2 text-base font-semibold">What should start this automation?</h2>
        <ul className="divide-y divide-border">
          {triggerKeys.map(key => {
            const trigger = automationTriggers[key]
            return <li key={key}>
              <Link href={path + "?create=" + key} className={cn(styles.row, "min-h-[4.5rem] px-0")}>
                <span className={styles.iconTile}><WorkspaceIcon name={trigger.icon} className="size-[18px]" /></span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm font-semibold">{trigger.title}</strong>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{trigger.detail}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          })}
        </ul>
      </section>
    ) : (
      <section className={cn(styles.panel, styles.flushPanel)} aria-label="Manage automations" aria-busy={state === "loading"}>
        <div className="flex flex-wrap items-center gap-1 border-b border-border p-2.5 sm:px-4" role="group" aria-label="Filter automations">
          {filterOptions.map(item => <button key={item.key} type="button" onClick={() => setFilter(item.key)} aria-pressed={filter === item.key}
            className="min-h-10 rounded-full px-3 text-sm font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground">
            {item.label}
          </button>)}
        </div>
        {state === "loading" ? (
          <p role="status" className="px-5 py-8 text-sm text-muted-foreground">Loading automations…</p>
        ) : visibleRules.length ? (
          <AutomationList automations={visibleRules} userId={userId}
            onSaved={saved => setRules(current => current.some(rule => rule.id === saved.id)
              ? current.map(rule => rule.id === saved.id ? saved : rule)
              : [saved, ...current])}
            onDeleted={id => setRules(current => current.filter(rule => rule.id !== id))} />
        ) : (
          <div className="space-y-2 px-5 py-10 text-center">
            <p role="status" className="text-sm font-semibold">{rules.length ? "No automations match this filter" : "No automations yet"}</p>
            {filter !== "all" ? (
              <button type="button" onClick={() => setFilter("all")} className="min-h-9 rounded-full px-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
                Clear filter
              </button>
            ) : <p className="text-sm text-muted-foreground">Create an automation to reply to a comment, DM or story.</p>}
          </div>
        )}
      </section>
    )}
  </div>
}
