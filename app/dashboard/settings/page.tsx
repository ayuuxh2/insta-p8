"use client"

import { useEffect, useState } from "react"
import { Save, Loader2, Check } from "lucide-react"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { AssistantSettings } from "@/components/dashboard/AssistantSettings"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import styles from "../dashboard.module.css"
import { toast } from "sonner"

const fields = [
    ["business_name", "Business name", "What should customers call your business?"],
    ["business_description", "What you do", "Describe your business and main offer."],
    ["services", "Services and prices", "List services, products, prices, and key details."],
    ["hours_location", "Hours and location", "Add opening hours, location, delivery, or service area."],
    ["policies", "Policies", "Add booking, refund, cancellation, and payment policies."],
    ["faq", "Frequently asked questions", "Add common customer questions and approved answers."],
] as const

export default function SettingsPage() {
    const { userId, sendingPaused, updateSendingPaused, isLoading: sessionLoading } = useDashboardSession()
    const [knowledge, setKnowledge] = useState<Record<string, string>>({})
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [loadFailed, setLoadFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const [saved, setSaved] = useState(false)
    const [updatingConnection, setUpdatingConnection] = useState(false)

    async function updateConnection(disconnect: boolean) {
        if (disconnect && !window.confirm("Disconnect Instagram and stop sending?")) return
        setUpdatingConnection(true)
        try {
            const response = await fetch("/api/instagram/session", disconnect ? { method: "DELETE" } : {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sendingPaused: !sendingPaused }),
            })
            if (!response.ok) throw new Error("Connection update failed")
            if (disconnect) window.location.replace("/")
            else updateSendingPaused((await response.json()).sendingPaused)
        } catch {
            toast.error("Could not update the Instagram connection.")
        } finally {
            setUpdatingConnection(false)
        }
    }

    useEffect(() => {
        if (!userId) return
        setLoading(true)
        setLoadFailed(false)
        fetch(`/api/business-profile?userId=${userId}`)
            .then((res) => { if (!res.ok) throw new Error(); return res.json() })
            .then((data) => setKnowledge(data.knowledge ?? {}))
            .catch(() => setLoadFailed(true))
            .finally(() => setLoading(false))
    }, [userId, attempt])

    const update = (key: string, value: string) => setKnowledge((current) => ({ ...current, [key]: value }))

    const save = async () => {
        if (!userId || saving) return
        setSaving(true)
        try {
            const res = await fetch("/api/business-profile", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId, knowledge }),
            })
            if (!res.ok) throw new Error()
            setSaved(true)
            setTimeout(() => setSaved(false), 2000)
        } catch { toast.error("Could not save business details") }
        finally { setSaving(false) }
    }

    if (sessionLoading || !userId) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>

    return (
        <div className={styles.page}>
          <div className="max-w-3xl">
            <DashboardPageHeader title="Settings" description="Manage your Instagram connection and automated replies." />
            <section className="space-y-4 border-y border-border py-6" aria-labelledby="instagram-connection">
                <h2 id="instagram-connection" className="font-semibold tracking-tight">Instagram connection</h2>
                <p className="text-sm text-foreground" role="status">Instagram sending is {sendingPaused ? "paused" : "enabled"}</p>
                <div className="flex flex-wrap gap-3">
                    <button className="rounded-md border px-3 py-2 text-sm" disabled={updatingConnection} onClick={() => updateConnection(false)}>
                        {sendingPaused ? "Resume sending" : "Pause sending"}
                    </button>
                    <button className="rounded-md border px-3 py-2 text-sm" disabled={updatingConnection} onClick={() => updateConnection(true)}>
                        Disconnect Instagram
                    </button>
                </div>
            </section>
            <AssistantSettings userId={userId} />
            <details className="border-b border-border py-6">
                <summary className="cursor-pointer font-semibold">Business details</summary>
                <p className="mt-2 text-sm text-muted-foreground">Give the assistant the facts it needs to answer customer questions.</p>
                {loadFailed ? <p role="alert" className="mt-4">Business details couldn’t load. <button className="underline" onClick={() => setAttempt(n => n + 1)}>Try again</button></p> : loading ? <p role="status">Loading details…</p> : <div className="mt-5 space-y-5">
                {fields.map(([key, label, placeholder]) => (
                    <label key={key} className="block space-y-2">
                        <span className="text-sm font-medium text-foreground">{label}</span>
                        <textarea value={knowledge[key] ?? ""} onChange={(event) => update(key, event.target.value)} placeholder={placeholder} rows={key === "business_name" ? 2 : 4} className="w-full rounded-lg border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
                    </label>
                ))}
            <button onClick={save} disabled={saving} className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                {saved ? "Saved" : "Save business details"}
            </button>
                </div>}
            </details>
          </div>
        </div>
    )
}
