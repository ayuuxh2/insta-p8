"use client"

import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import { automationTriggers } from "@/components/dashboard/automation-triggers"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { useDashboardStats, type DashboardStats } from "@/hooks/use-dashboard-stats"
import styles from "./dashboard.module.css"

const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" })
const axisNumber = new Intl.NumberFormat(undefined, { notation: "compact" })
const signedCount = new Intl.NumberFormat(undefined, { signDisplay: "exceptZero" })

export default function DashboardPage() {
  const { userId, needsReconnect } = useDashboardSession()
  const { stats, loading, retry } = useDashboardStats(userId, "overview")
  const trends = stats?.trends
  const metrics = [
    ["Messages sent", stats?.metrics.messagesSent, trends?.messagesSent],
    ["Active automations", stats?.metrics.activeTriggers, undefined],
    ["Conversations", stats?.metrics.audienceReached, trends?.newConversations],
  ] as const

  return <div className={styles.page}>
    <DashboardPageHeader title="Overview">
      {needsReconnect
        ? <a href="/api/instagram/login" className={styles.primary}>Reconnect Instagram <WorkspaceIcon name="arrow-up-right-01" /></a>
        : <Link href="/dashboard/automations?create=new" className={styles.primary}><WorkspaceIcon name="add-01" />New automation</Link>}
    </DashboardPageHeader>
    <dl className={styles.metrics} aria-label="Workspace totals" aria-describedby={trends ? "metric-period" : undefined}
      aria-busy={loading} data-trends={trends ? "" : undefined}>
      {metrics.map(([label, value, change]) => <div key={label}>
        <dt>{label}</dt>
        <dd>
          <span>{value?.toLocaleString() ?? "—"}</span>
          {change !== undefined && <span className={styles.metricDelta} data-direction={Math.sign(change)}>
            <span className="sr-only">{label === "Conversations" ? "Change in new conversations " : "Change in messages sent "}</span>
            {signedCount.format(change)}
          </span>}
        </dd>
      </div>)}
    </dl>
    {trends && <p id="metric-period" className={styles.metricPeriod}>Last 7 days vs previous 7 days · UTC</p>}
    {loading ? <p role="status" className={styles.notice}>Loading activity…</p>
      : !stats ? <div role="status" className={styles.notice}>Workspace activity couldn’t load. <button onClick={retry} className="underline underline-offset-4">Try again</button></div>
      : <div className={styles.overviewGrid}>
          <ActivityChart days={stats.activity} />
          <section className={styles.panel} aria-labelledby="automations-heading">
            <div className={styles.sectionHead}><h2 id="automations-heading">Recent automations</h2><SectionLink href="/dashboard/automations" label="View all automations" /></div>
            {stats.recentAutomations.length ? <ul className={styles.panelList}>{stats.recentAutomations.map(rule => {
              const source = automationTriggers[rule.trigger_source] ?? automationTriggers.comment
              return <li key={rule.id}><Link className={styles.row} href={{ pathname: "/dashboard/automations", query: { edit: rule.id } }}>
                <span className={styles.iconTile}><WorkspaceIcon name={source.icon} /></span>
                <span className={styles.rowText}><strong>{rule.name}</strong><small>{source.label}</small></span>
                <span className={styles.status} data-active={rule.is_active}>{rule.is_active ? "Active" : "Paused"}</span>
              </Link></li>
            })}</ul> : <p className={styles.notice}>Your first automation will appear here once you publish it.</p>}
          </section>
          <section className={`${styles.panel} ${styles.repliesPanel}`} aria-labelledby="replies-heading">
            <div className={styles.sectionHead}><h2 id="replies-heading">Recent replies</h2><SectionLink href="/dashboard/inbox" label="Open inbox" text="Open inbox" /></div>
            {stats.recentActivity.length ? <ul className={styles.panelList}>{stats.recentActivity.map(message => <li key={message.id}>
              <Link className={styles.row} href={{ pathname: "/dashboard/inbox", query: { conversation: message.conversation_id } }}>
                <span className={styles.iconTile}><WorkspaceIcon name="inbox" /></span>
                <span className={styles.rowText}><strong>{message.recipient?.recipient_username ? "@" + message.recipient.recipient_username : "Instagram contact"}</strong><small>{message.content}</small></span>
                <time className="text-xs text-muted-foreground" dateTime={message.created_at}>{new Date(message.created_at).toLocaleDateString(undefined, {month:"short", day:"numeric"})}</time>
              </Link>
            </li>)}</ul> : <p className={styles.notice}>Replies will appear here when you send a message.</p>}
          </section>
        </div>}
  </div>
}

function SectionLink({ href, label, text = "View all" }: { href: string; label: string; text?: string }) {
  return <Link href={href} aria-label={label} className={styles.sectionLink}>{text}<WorkspaceIcon name="arrow-up-right-01" className="size-4" /></Link>
}

function ActivityChart({ days }: { days: DashboardStats["activity"] }) {
  const total = days.reduce((sum, day) => sum + day.count, 0)
  const tickStyle = { fill: "var(--muted-foreground)", fontSize: 11 }
  return <section className={styles.panel} aria-labelledby="activity-heading">
    <div className={styles.sectionHead}>
      <h2 id="activity-heading">Message activity</h2>
      <span className={styles.period}>Last 7 days · UTC</span>
    </div>
    {total === 0 ? <p className={styles.chartEmpty}>No messages sent in the last 7 days.</p> : <>
      <p className={styles.chartTotal}><strong>{total.toLocaleString()}</strong> messages sent</p>
      <div className={styles.chart}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ left: 0, right: 2, top: 5, bottom: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" interval={0} axisLine={false} tickLine={false} tickMargin={8} tick={tickStyle}
              tickFormatter={date => weekdayLabel.format(new Date(date))} />
            <YAxis allowDecimals={false} width={32} tickCount={4} axisLine={false} tickLine={false} tick={tickStyle}
              tickFormatter={value => axisNumber.format(value)} />
            <Tooltip labelFormatter={date => dayLabel.format(new Date(date))} cursor={{ fill: "var(--muted)" }}
              contentStyle={{ background: "var(--card)", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 12 }} />
            <Bar dataKey="count" name="Messages" fill="var(--chart-bar)" activeBar={{ fill: "var(--foreground)" }}
              radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only" aria-label="Daily message counts">{days.map(day => <li key={day.date}>{dayLabel.format(new Date(day.date))}, {day.count} messages</li>)}</ul>
    </>}
  </section>
}
