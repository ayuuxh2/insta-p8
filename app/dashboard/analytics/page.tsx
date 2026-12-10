"use client"

import styles from "../dashboard.module.css"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { useDashboardStats } from "@/hooks/use-dashboard-stats"

export default function AnalyticsPage() {
  const { userId } = useDashboardSession()
  const { stats, loading, retry } = useDashboardStats(userId)
  const metrics = stats?.metrics

  return <div className={styles.page}>
    <DashboardPageHeader title="Insights" description="All-time workspace totals" />
    {loading ? <p role="status" className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">Loading workspace totals…</p>
      : !metrics ? <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
        <p className="text-sm text-muted-foreground">Workspace totals couldn’t load.</p>
        <button type="button" onClick={retry} className="rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-accent">Try again</button>
      </div>
        : <>
          <dl className={styles.metrics}>
            <Total label="Conversations" value={metrics.audienceReached} />
            <Total label="Messages sent" value={metrics.messagesSent} />
            <Total label="Automations" value={metrics.totalAutomations} />
          </dl>
          <section className="border-t border-border py-6" aria-labelledby="rule-status">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="rule-status" className="font-semibold tracking-tight">Automation status</h2>
              <Link href="/dashboard/automations" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">Manage automations <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
            {metrics.totalAutomations > 0 ? <>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: Math.min(100, metrics.activeTriggers / metrics.totalAutomations * 100) + "%" }} />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">{metrics.activeTriggers.toLocaleString()} active · {Math.max(0, metrics.totalAutomations - metrics.activeTriggers).toLocaleString()} inactive</p>
            </> : <p className="mt-4 text-sm text-muted-foreground">No automations yet.</p>}
          </section>
        </>}
  </div>
}

function Total({ label, value }: { label: string; value: number }) {
  return <div>
    <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
    <dd className="mt-2 text-3xl font-semibold tracking-[-0.045em] tabular-nums">{value.toLocaleString()}</dd>
  </div>
}
