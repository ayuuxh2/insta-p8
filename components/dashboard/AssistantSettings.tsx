"use client"

import { useEffect, useState } from "react"
import { Switch } from "@/components/ui/switch"
import { toast } from "sonner"

type Preferences = { enabled: boolean; ai_context: string; ai_base_url: string; ai_model: string; has_api_key: boolean }

export function AssistantSettings({ userId }: { userId: string }) {
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [key, setKey] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoadFailed(false)
    fetch("/api/groq/auto-reply?" + new URLSearchParams({ userId }), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error()
        const data = await res.json()
        if (!controller.signal.aborted) setPrefs({ enabled: !!data.enabled, ai_context: data.ai_context ?? "", ai_model: data.ai_model ?? "", ai_base_url: data.ai_base_url ?? "", has_api_key: !!data.has_api_key })
      }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
    return () => controller.abort()
  }, [userId, attempt])

  async function save(toggleOnly: boolean) {
    if (!prefs || saving) return
    setSaving(true)
    try {
      const changes = toggleOnly ? { enabled: !prefs.enabled } : {
        ai_context: prefs.ai_context, ai_base_url: prefs.ai_base_url, ai_model: prefs.ai_model,
        ...(key.trim() ? { groq_api_key: key.trim() } : {}),
      }
      const res = await fetch("/api/groq/auto-reply", { method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ userId, ...changes }) })
      if (!res.ok) throw new Error((await res.json()).error)
      if (toggleOnly) setPrefs({ ...prefs, enabled: !prefs.enabled })
      else {
        setPrefs({ ...prefs, has_api_key: prefs.has_api_key || !!key.trim() })
        setKey("")
        toast.success("Assistant settings saved")
      }
    } catch (error) { toast.error(error instanceof Error && error.message || "Could not save assistant settings") }
    finally { setSaving(false) }
  }

  const input = "mt-2 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
  return <section className="border-b border-border py-6">
    <div className="flex items-center justify-between gap-4">
      <div><h2 className="font-semibold">AI replies</h2><p className="mt-1 text-sm text-muted-foreground">Reply to direct messages that don’t match an automation.</p></div>
      {prefs && <Switch aria-label="Enable AI replies" checked={prefs.enabled} disabled={saving} onCheckedChange={() => save(true)} />}
    </div>
    {loadFailed ? <p role="alert" className="mt-3 text-sm">Assistant settings couldn’t load. <button className="underline" onClick={() => setAttempt(n => n + 1)}>Try again</button></p>
      : !prefs ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading assistant settings…</p>
      : <details className="mt-3">
        <summary className="w-fit cursor-pointer py-2 text-sm font-medium">Configure AI replies</summary>
        <fieldset disabled={saving} className="mt-3 space-y-4">
          <label className="block text-sm font-medium">Reply instructions<textarea value={prefs.ai_context} onChange={e => setPrefs({...prefs, ai_context:e.target.value})} rows={3} placeholder="Describe your tone and what the assistant should say." className={input} /></label>
          <details><summary className="w-fit cursor-pointer text-sm text-muted-foreground">AI provider settings</summary>
            <div className="mt-4 grid gap-4">
              <label className="text-sm">API key<input type="password" autoComplete="off" className={input} value={key} onChange={e => setKey(e.target.value)} placeholder={prefs.has_api_key ? "Enter a new key to replace the saved key" : "Enter your provider key"} /></label>
              <label className="text-sm">Provider URL<input className={input} value={prefs.ai_base_url} onChange={e => setPrefs({...prefs, ai_base_url:e.target.value})} placeholder="Use the default provider" /></label>
              <label className="text-sm">Model<input className={input} value={prefs.ai_model} onChange={e => setPrefs({...prefs, ai_model:e.target.value})} placeholder="Use the default model" /></label>
            </div>
          </details>
          <button type="button" onClick={() => save(false)} className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">{saving ? "Saving…" : "Save assistant settings"}</button>
        </fieldset>
      </details>}
  </section>
}
