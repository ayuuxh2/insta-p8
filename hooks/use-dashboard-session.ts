"use client"

import { createContext, useContext } from "react"
import type { useInstagramSession } from "./use-instagram-session"

const DashboardSession = createContext<ReturnType<typeof useInstagramSession> | null>(null)
export const DashboardSessionProvider = DashboardSession.Provider

export function useDashboardSession() {
  const session = useContext(DashboardSession)
  if (!session) throw new Error("Dashboard session provider is missing")
  return session
}
