"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

type InstagramSession = {
    userId: string
    username: string
    profilePic: string | null
    needsReconnect: boolean
    sendingPaused: boolean
}

export function useInstagramSession() {
    const [session, setSession] = useState<InstagramSession | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const router = useRouter()

    useEffect(() => {
        let active = true
        fetch("/api/instagram/session", { cache: "no-store" })
            .then((response) => response.ok ? response.json() : null)
            .then((data) => { if (active) setSession(data) })
            .catch(() => { if (active) setSession(null) })
            .finally(() => { if (active) setIsLoading(false) })
        return () => { active = false }
    }, [])

    const logout = async () => {
        try {
            const response = await fetch("/api/instagram/logout", { method: "POST" })
            if (!response.ok) throw new Error("Logout failed")
            setSession(null)
            router.replace("/")
        } catch {
            toast.error("Could not sign out. Try again.")
        }
    }

    return {
        userId: session?.userId ?? null,
        username: session?.username ?? null,
        profilePic: session?.profilePic ?? null,
        needsReconnect: session?.needsReconnect ?? false,
        sendingPaused: session?.sendingPaused ?? false,
        updateSendingPaused: (sendingPaused: boolean) => {
            setSession((current) => current ? { ...current, sendingPaused } : current)
        },
        isLoading,
        logout,
    }
}
