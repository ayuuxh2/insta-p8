"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, Loader2, MessageSquare, Plus } from "lucide-react"
import { useInstagramSession } from "@/hooks/use-instagram-session"

interface DashboardStats {
  metrics: { totalAutomations: number; activeTriggers: number; audienceReached: number; messagesSent: number }
  recentActivity: Array<{ id: string; content: string; created_at: string; recipient?: { recipient_username: string } }>
}

export default function DashboardPage() {
  const { username, userId, isLoading: sessionLoading } = useInstagramSession()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!userId) return
    fetch(`/api/dashboard/stats?userId=${userId}`)
      .then(response => response.json())
      .then(data => { if (data && !data.error) setStats(data) })
      .catch(error => console.error("Failed to load dashboard stats", error))
      .finally(() => setLoading(false))
  }, [userId])

  if (sessionLoading || loading) return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>

  const metrics = stats?.metrics
  return (
    <div className="mx-auto w-full max-w-[1440px] px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
      <header className="flex flex-col justify-between gap-5 pb-9 sm:flex-row sm:items-center">
        <div><p className="text-xs text-muted-foreground">Overview</p><h1 className="mt-4 text-[32px] font-medium leading-tight tracking-[-0.045em]">Hey, {username || "creator"}<span className="text-muted-foreground">.</span></h1><p className="mt-2 text-[13px] text-muted-foreground">Here's what's happening with your Instagram.</p></div>
        <Link href="/dashboard/automations" className="inline-flex h-10 w-fit items-center gap-2 rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"><Plus className="size-3.5" />Create workflow</Link>
      </header>

      <section className="grid grid-cols-2 gap-x-8 gap-y-7 border-y border-border py-7 lg:grid-cols-4" aria-label="Account summary">
        <Metric label="Workflows" value={metrics?.totalAutomations ?? 0} />
        <Metric label="Active triggers" value={metrics?.activeTriggers ?? 0} />
        <Metric label="Messages sent" value={metrics?.messagesSent ?? 0} />
        <Metric label="People reached" value={metrics?.audienceReached ?? 0} />
      </section>

      <div className="py-9">
        <section className="overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-5"><div><h2 className="text-sm font-semibold">Recent conversations</h2><p className="mt-1 text-xs text-muted-foreground">Latest replies sent by your workflows</p></div><Link href="/dashboard/inbox" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">View all<ArrowRight className="size-3.5" /></Link></div>
          <div className="divide-y divide-border">
            {stats?.recentActivity?.length ? stats.recentActivity.slice(0, 6).map(message => <div key={message.id} className="flex items-center gap-3 py-5"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary"><MessageSquare className="size-4" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">@{message.recipient?.recipient_username || "instagram_user"}</p><p className="mt-1 truncate text-xs text-muted-foreground">{message.content}</p></div><time className="text-xs text-muted-foreground">{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></div>) : <EmptyState icon={MessageSquare} title="Quiet for now." description="Your automated conversations will appear here." />}
          </div>
        </section>

      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-3 text-[34px] font-normal leading-none tracking-[-0.05em] tabular-nums">{value.toLocaleString()}</p></div>
}

function EmptyState({ icon: Icon, title, description }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><span className="flex size-10 items-center justify-center rounded-lg bg-secondary"><Icon className="size-4 text-muted-foreground" /></span><h3 className="mt-4 text-sm font-medium">{title}</h3><p className="mt-1.5 text-xs text-muted-foreground">{description}</p></div>
}
