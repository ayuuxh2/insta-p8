"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactElement } from "react"
import { ChevronRight, LifeBuoy } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { cn } from "@/lib/utils"

const navItems = [
  { href: "/dashboard", label: "Overview", icon: "home-01" },
  { href: "/dashboard/automations", label: "Automations", icon: "workflow-square-01" },
  { href: "/dashboard/inbox", label: "Inbox", icon: "inbox" },
  { href: "/dashboard/analytics", label: "Insights", icon: "chart-bar-line" },
  { href: "/dashboard/ice-breakers", label: "Conversation starters", icon: "message-01" },
  { href: "/dashboard/settings", label: "Settings", icon: "settings-01" },
] as const

interface SidebarProps {
  className?: string
  onNavigate?: () => void
  collapsed?: boolean
  onToggle?: () => void
}

const quietIcon = "grid size-9 shrink-0 place-items-center rounded-full text-[var(--sidebar-muted-foreground)] hover:text-sidebar-foreground"

export function Sidebar({ className, onNavigate, collapsed = false, onToggle }: SidebarProps) {
  const pathname = usePathname()
  const { username, profilePic, logout, needsReconnect, sendingPaused } = useDashboardSession()
  const connection = needsReconnect ? "Reconnect needed" : sendingPaused ? "Sending paused" : "Connected"
  const collapseLabel = collapsed ? "Expand sidebar" : "Collapse sidebar"
  const iconButton = cn(quietIcon, collapsed && "size-11")
  const hint = (label: string, trigger: ReactElement) => collapsed ? (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={12} className="rounded-lg">{label}</TooltipContent>
    </Tooltip>
  ) : trigger
  const itemClass = (active: boolean) => cn(
    "flex items-center rounded-full text-sm transition-colors",
    collapsed ? "size-11 justify-center" : "min-h-10 gap-2.5 px-3",
    active ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "font-medium text-[var(--sidebar-muted-foreground)] hover:text-sidebar-foreground",
  )

  return (
    <aside className={cn("flex min-h-0 flex-col bg-sidebar text-sidebar-foreground", className)}>
      <div className={cn("flex shrink-0 items-center pt-4", collapsed ? "flex-col gap-1 pb-2" : "justify-between gap-2 px-4 pb-4")}>
        <Link href="/dashboard" onClick={onNavigate} aria-label="Insta-P8 overview" className="flex min-w-0 items-center gap-2.5 rounded-xl">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><span aria-hidden="true" className="brand-mark size-6" /></span>
          {!collapsed && <span className="truncate text-base font-semibold tracking-tight">insta-p8</span>}
        </Link>
        {onToggle && <button type="button" onClick={onToggle} aria-label={collapseLabel}
          aria-expanded={!collapsed} aria-controls="desktop-dashboard-navigation" title={collapseLabel} className={iconButton}>
          {collapsed ? <ChevronRight className="size-[18px]" aria-hidden="true" />
            : <WorkspaceIcon name="sidebar-left" className="size-[18px]" />}
        </button>}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-2.5 pb-2.5">
        <nav id={onToggle ? "desktop-dashboard-navigation" : undefined}
          className={cn("grid gap-1", collapsed ? "justify-items-center py-1" : "p-1")} aria-label="Dashboard navigation">
          {navItems.map(({ href, label, icon }) => {
            const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"))
            return <div key={href}>
              {hint(label, <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                aria-label={collapsed ? label : undefined} className={itemClass(active)}>
                <WorkspaceIcon name={icon} className={cn("shrink-0", collapsed ? "size-5" : "size-[18px]")} />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>)}
            </div>
          })}
        </nav>

        <div className={cn("mt-auto", collapsed ? "grid gap-2" : "space-y-2")}>
          <div className={cn("flex items-center justify-between", collapsed && "flex-col gap-1")}>
            {hint("Email support", <a href="mailto:support@ayuuxh.com" aria-label="Email support at support@ayuuxh.com"
              title={collapsed ? undefined : "support@ayuuxh.com"} className={itemClass(false)}>
              <LifeBuoy className={cn("shrink-0", collapsed ? "size-5" : "size-4")} strokeWidth={1.8} aria-hidden="true" />
              {!collapsed && <span>Support</span>}
            </a>)}
            <ThemeToggle className={iconButton} />
          </div>
          <div className={cn("flex items-center gap-1", collapsed ? "flex-col border-t border-sidebar-border pt-2" : "rounded-2xl bg-sidebar-accent p-1")}>
            {hint("@" + username + " · " + connection, <Link href="/dashboard/settings" onClick={onNavigate}
              aria-label={collapsed ? "Instagram account settings, " + connection : undefined}
              className={cn("flex items-center", collapsed ? "size-11 justify-center rounded-full" : "min-w-0 flex-1 gap-2 rounded-xl p-1.5")}>
              <span className={cn("grid size-8 shrink-0 place-items-center overflow-hidden rounded-full text-xs font-semibold",
                collapsed ? "bg-sidebar-accent" : "bg-sidebar")}>
                {profilePic ? <img src={profilePic} alt="" className="size-full object-cover" /> : username?.charAt(0).toUpperCase()}
              </span>
              {!collapsed && <span className="min-w-0">
                <span className="block truncate text-xs font-semibold">@{username}</span>
                <span role="status" className="block truncate text-[11px] text-[var(--sidebar-muted-foreground)]">{connection}</span>
              </span>}
            </Link>)}
            {hint("Sign out", <button type="button" onClick={logout} aria-label="Sign out"
              title={collapsed ? undefined : "Sign out"} className={iconButton}>
              <WorkspaceIcon name="logout-01" className={collapsed ? "size-[18px]" : "size-4"} />
            </button>)}
          </div>
        </div>
      </div>
    </aside>
  )
}
