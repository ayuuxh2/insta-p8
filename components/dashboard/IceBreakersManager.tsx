"use client"

import { useState, useEffect } from "react"
import { useDashboardSession } from "@/hooks/use-dashboard-session"
import { DashboardPageHeader } from "@/components/layout/dashboard-page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Loader2, Plus, Trash2, Save, RefreshCw } from "lucide-react"
import { toast } from "sonner"

type IceBreakerRow = { id?: string; question: string; response: string }

export function IceBreakersManager() {
    const { userId } = useDashboardSession()
    const [breakers, setBreakers] = useState<IceBreakerRow[]>([])
    const [saving, setSaving] = useState(false)
    const [fetching, setFetching] = useState(true)

    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        setFailed(false)
        setFetching(true)
        if (!userId) return
        fetch(`/api/ice-breakers?userId=${userId}`)
            .then(res => { if (!res.ok) throw new Error(); return res.json() })
            .then(data => {
                if (Array.isArray(data)) setBreakers(data)
                setFetching(false)
            })
            .catch(() => {
                setFailed(true)
                setFetching(false)
            })
    }, [userId, attempt])

    const handleAdd = () => {
        if (breakers.length >= 4) {
            toast.error("Instagram allows up to four conversation starters.")
            return
        }
        setBreakers([...breakers, { question: "", response: "" }])
    }

    const handleChange = (index: number, field: "question" | "response", value: string) => {
        const newBreakers = [...breakers]
        newBreakers[index] = { ...newBreakers[index], [field]: value }
        setBreakers(newBreakers)
    }

    const handleRemove = (index: number) => {
        setBreakers(breakers.filter((_, i) => i !== index))
    }

    const handleSave = async () => {
        if (!userId) return

        // Validation
        if (breakers.some(b => !b.question?.trim() || !b.response?.trim())) {
            toast.error("Please fill in all fields")
            return
        }

        setSaving(true)
        try {
            const res = await fetch("/api/ice-breakers", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId, iceBreakers: breakers })
            })
            const data = await res.json()
            if (data.success) {
                if (data.warning) toast.warning(data.warning)
                else toast.success("Conversation starters synced")
            } else {
                toast.error("Failed to save")
            }
        } catch (e) {
            toast.error("Error saving")
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="max-w-3xl">
            <DashboardPageHeader title="Conversation starters" description="Questions people see when they start a chat with you.">
                <Button
                    onClick={handleSave}
                    disabled={!userId || saving || fetching || failed}
                    className="rounded-full bg-primary text-primary-foreground font-semibold"
                >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                    Save to Instagram
                </Button>
            </DashboardPageHeader>
            {failed ? <p role="alert">Conversation starters couldn’t load. <button className="underline" onClick={() => setAttempt(n => n + 1)}>Try again</button></p>
            : fetching ? <p role="status" className="text-sm text-muted-foreground">Loading conversation starters…</p>
            : <div className="space-y-6">
            <div className="space-y-4">
                {breakers.map((item, idx) => (
                    <div key={idx} className="bg-card border border-border p-4 rounded-xl space-y-3 relative group">
                        <div className="flex justify-between items-start gap-4">
                            <div className="flex-1 space-y-3">
                                <div>
                                    <label htmlFor={`question-${idx}`} className="text-sm font-medium">Question</label>
                                    <Input id={`question-${idx}`}
                                        value={item.question}
                                        onChange={e => handleChange(idx, "question", e.target.value)}
                                        placeholder="e.g., What are your prices?"
                                        className="bg-background border-input mt-1 focus-visible:ring-ring"
                                        maxLength={80}
                                    />
                                </div>
                                <div>
                                    <label htmlFor={`reply-${idx}`} className="text-sm font-medium">Automatic reply</label>
                                    <Textarea id={`reply-${idx}`}
                                        value={item.response}
                                        onChange={e => handleChange(idx, "response", e.target.value)}
                                        placeholder="The reply users will receive..."
                                        className="bg-background border-input mt-1 focus-visible:ring-ring"
                                        rows={2}
                                    />
                                </div>
                            </div>
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleRemove(idx)}
                                aria-label="Remove conversation starter"
                                className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                                <Trash2 className="w-4 h-4" />
                            </Button>
                        </div>
                    </div>
                ))}

                {breakers.length === 0 && (
                    <div className="text-center py-10 border border-border rounded-xl text-muted-foreground bg-card">
                        Add a question people can tap to start a conversation.
                    </div>
                )}

                {breakers.length < 4 && (
                    <Button
                        variant="outline"
                        onClick={handleAdd}
                        className="w-full border-border bg-card hover:bg-accent text-muted-foreground hover:text-foreground"
                    >
                        <Plus className="w-4 h-4 mr-2" /> Add question
                    </Button>
                )}
            </div>

            <div className="bg-muted border border-border p-4 rounded-xl flex gap-3 text-sm text-foreground">
                <RefreshCw className="w-5 h-5 shrink-0 text-muted-foreground" />
                <p>
                    After you save, it may take a few minutes for Instagram to show your changes.
                </p>
            </div>
            </div>}
        </div>
    )
}
