"use client"

import { useEffect, useState } from "react"
import { AlertCircle, ArrowRight, Instagram, LoaderCircle } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { DashboardSessionProvider } from "@/hooks/use-dashboard-session"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { cn } from "@/lib/utils"
import styles from "./dashboard.module.css"

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = useInstagramSession()
  const { userId, username, isLoading, needsReconnect } = session
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useEffect(() => {
    setSidebarCollapsed(localStorage.getItem("insta-p8-sidebar") === "collapsed")
  }, [])

  function toggleSidebar() {
    const next = !sidebarCollapsed
    setSidebarCollapsed(next)
    localStorage.setItem("insta-p8-sidebar", next ? "collapsed" : "expanded")
  }

  if (isLoading) {
    return <main className={cn(styles.palette, "grid min-h-dvh place-items-center bg-background text-muted-foreground")} aria-busy="true">
      <span className="sr-only">Loading Instagram workspace</span>
      <LoaderCircle className="size-6 animate-spin" aria-hidden="true" />
    </main>
  }

  if (!userId || !username) {
    return <main className={cn(styles.palette, "grid min-h-dvh place-items-center bg-background p-6 text-foreground")}>
      <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-8 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground"><Instagram className="size-5" aria-hidden="true" /></span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Connect Instagram</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Sign in to open your Insta‑P8 workspace.</p>
        <a href="/api/instagram/login" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2">
          Continue with Instagram <ArrowRight className="size-4" aria-hidden="true" />
        </a>
      </section>
    </main>
  }

  return (
    <DashboardSessionProvider value={session}>
      <div className={cn(styles.palette, "flex min-h-dvh bg-background text-foreground")}>
        <a href="#workspace-content" className="sr-only z-[60] rounded-lg bg-primary p-3 text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-3">Skip to content</a>
        <div className={cn("fixed inset-y-3 left-3 z-40 hidden transition-[width] duration-200 md:block motion-reduce:transition-none", sidebarCollapsed ? "w-[68px]" : "w-56")}>
          <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} className="h-full rounded-[1.5rem] border border-sidebar-border" />
        </div>
        <div className={cn("flex min-w-0 flex-1 flex-col transition-[padding] duration-200 motion-reduce:transition-none", sidebarCollapsed ? "md:pl-20" : "md:pl-[236px]")}>
          <main id="workspace-content" tabIndex={-1} className="dashboard-canvas relative min-w-0 flex-1">
            {needsReconnect && <div className="border-b border-border bg-card" role="status">
              <div className={cn(styles.contentWidth, "flex flex-wrap items-center justify-between gap-3 py-3 text-sm")}>
                <span className="inline-flex items-center gap-2"><AlertCircle className="size-4" aria-hidden="true" />Instagram access expired.</span>
                <a className="inline-flex items-center gap-1.5 font-semibold text-foreground underline underline-offset-4" href="/api/instagram/login">Reconnect Instagram <ArrowRight className="size-3.5" aria-hidden="true" /></a>
              </div>
            </div>}
            {children}
          </main>
        </div>
      </div>
    </DashboardSessionProvider>
  )
}
