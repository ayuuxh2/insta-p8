"use client"

import { useState } from "react"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Sidebar } from "@/components/layout/sidebar"
import { cn } from "@/lib/utils"
import styles from "@/app/dashboard/dashboard.module.css"

export function MobileNav() {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="size-11 shrink-0 rounded-full border-border bg-card text-foreground md:hidden" aria-label="Open dashboard navigation">
          <WorkspaceIcon name="sidebar-left" className="size-5" aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" aria-describedby={undefined} className={cn(styles.palette, "inset-y-3 left-3 h-auto w-[min(18rem,calc(100%-1.5rem))] gap-0 overflow-hidden rounded-[1.5rem] border border-sidebar-border bg-sidebar p-0 text-sidebar-foreground motion-reduce:animate-none")}>
        <SheetTitle className="sr-only">Dashboard navigation</SheetTitle>
        <Sidebar className="h-full" onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  )
}
