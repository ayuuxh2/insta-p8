import type { ReactNode } from "react"
import { MobileNav } from "@/components/layout/mobile-nav"
import styles from "@/app/dashboard/dashboard.module.css"

export function DashboardPageHeader({ title, description, children }: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return <header className={styles.pageHead}>
    <div className={styles.titleRow}>
      <MobileNav />
      <div className="min-w-0">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
    </div>
    {children}
  </header>
}
