"use client"

import { useTheme } from "@/components/theme-provider"
import { WorkspaceIcon } from "@/components/ui/workspace-icon"
import { cn } from "@/lib/utils"

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, toggle } = useTheme()
  const label = `Switch to ${resolvedTheme === "dark" ? "light" : "dark"} theme`
  return <button type="button" onClick={toggle} aria-label={label} title={label} className={cn("grid size-11 place-items-center rounded-full", className)}>
    <WorkspaceIcon name={resolvedTheme === "dark" ? "sun-03" : "moon-02"} className="size-[18px]" />
  </button>
}
