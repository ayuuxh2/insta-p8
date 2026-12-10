"use client"

import { useEffect, useState } from "react"

import type { Automation } from "@/lib/types"

export type DashboardStats = {
  metrics: { totalAutomations: number; activeTriggers: number; audienceReached: number; messagesSent: number }
  activity: Array<{ date: string; count: number }>
  trends: { messagesSent: number; newConversations: number } | null
  recentAutomations: Pick<Automation, "id" | "name" | "trigger_source" | "is_active">[]
  recentActivity: Array<{
    id: string
    conversation_id: string
    content: string
    created_at: string
    recipient?: { recipient_username: string }
  }>
}

export function useDashboardStats(userId: string | null, view: "overview" | "totals" = "totals") {
  const [result, setResult] = useState<{ userId: string; stats: DashboardStats | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const params = new URLSearchParams({ userId, view })
    fetch("/api/dashboard/stats?" + params, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Stats unavailable")
        const stats: DashboardStats = await response.json()
        if (!controller.signal.aborted) setResult({ userId, stats })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ userId, stats: null })
      })
    return () => controller.abort()
  }, [userId, view, attempt])

  const current = result?.userId === userId ? result : null
  return {
    stats: current?.stats,
    loading: !current,
    retry: () => {
      setResult(null)
      setAttempt((count) => count + 1)
    },
  }
}
