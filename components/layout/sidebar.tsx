"use client"

import type React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUpRight, ChevronLeft, ChevronRight, Home, LifeBuoy, LogOut, MessageCircle, MessagesSquare, Settings2, ChartNoAxesCombined, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/theme-toggle"

const NAV = [
  { href: "/dashboard", label: "Overview", icon: Home },
  { href: "/dashboard/automations", label: "Auto replies", icon: Zap },
  { href: "/dashboard/inbox", label: "Conversations", icon: MessageCircle },
  { href: "/dashboard/ice-breakers", label: "Conversation starters", icon: MessagesSquare },
  { href: "/dashboard/analytics", label: "Insights", icon: ChartNoAxesCombined },
]

interface SidebarProps extends React.HTMLAttributes<HTMLDivElement> {
  username?: string
  profilePic?: string | null
  onLogout?: () => void
  onNavigate?: () => void
  collapsed?: boolean
  onToggle?: () => void
}

export function Sidebar({ className, username = "creator", profilePic, onLogout, onNavigate, collapsed = false, onToggle, ...props }: SidebarProps) {
  const pathname = usePathname()

  const itemClass = (active: boolean) => cn(
    "relative flex h-10 items-center rounded-lg text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
    collapsed ? "justify-center px-0" : "gap-3 px-3",
    active ? "bg-sidebar-accent font-medium text-sidebar-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
  )

  return (
    <aside className={cn("flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground", className)} {...props}>
      <div className={cn("flex h-20 shrink-0 items-center", collapsed ? "justify-center" : "px-4")}>
        <Link href="/dashboard" onClick={onNavigate} aria-label="insta-p8 home" className={cn("flex items-center gap-2.5 rounded-lg", !collapsed && "px-2")}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary text-[15px] font-semibold tracking-tighter text-sidebar-primary-foreground">p8</span>
          {!collapsed && <span className="text-base font-semibold tracking-[-0.04em]">insta-p8</span>}
        </Link>
        {!collapsed && onToggle && <button onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" className="ml-auto flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"><ChevronLeft className="size-4" /></button>}
      </div>

      {collapsed && onToggle && <div className="px-3 pt-3"><button onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar" className="flex size-10 w-full items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"><ChevronRight className="size-4" /></button></div>}

      <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4" aria-label="Dashboard navigation">
        {NAV.map(item => {
          const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"))
          const Icon = item.icon
          return <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined} title={collapsed ? item.label : undefined} className={itemClass(active)}>
            <Icon className="size-[17px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        })}

        <div className="py-3" />

        <Link href="/dashboard/settings" onClick={onNavigate} aria-current={pathname === "/dashboard/settings" ? "page" : undefined} aria-label={collapsed ? "Preferences" : undefined} title={collapsed ? "Preferences" : undefined} className={itemClass(pathname === "/dashboard/settings")}>
          <Settings2 className="size-[17px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
          {!collapsed && <span>Preferences</span>}
        </Link>
        <a href="https://t.me/instagramautomationp8" target="_blank" rel="noopener noreferrer" aria-label={collapsed ? "Help and support" : undefined} title={collapsed ? "Help and support" : undefined} className={itemClass(false)}>
          <LifeBuoy className="size-[17px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
          {!collapsed && <span>Help and support</span>}
          {!collapsed && <ArrowUpRight className="ml-auto size-3.5 opacity-50" aria-hidden="true" />}
        </a>
      </nav>

      <div className="shrink-0 p-3">
        {!collapsed && <div className="mb-3 flex items-center justify-between px-1"><span className="text-xs text-muted-foreground">Appearance</span><ThemeToggle className="h-7 w-14" /></div>}
        <div className={cn("flex items-center border-t border-sidebar-border px-1 pt-4 pb-1", collapsed ? "justify-center" : "gap-2.5")}>
          <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
            {profilePic ? <img src={profilePic} alt={username} className="size-full object-cover" /> : username.charAt(0).toUpperCase()}
          </div>
          {!collapsed && <><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">@{username}</p><p className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-1 rounded-full bg-success" />Connected</p></div><button onClick={onLogout} aria-label="Log out" title="Log out" className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar hover:text-destructive"><LogOut className="size-3.5" /></button></>}
        </div>
      </div>
    </aside>
  )
}
