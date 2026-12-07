"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"

type Comment = { id: string; text: string; timestamp: string; username?: string }

export function PastComments({ ruleId, posts }: { ruleId: string; posts: string[] }) {
  const [postId, setPostId] = useState(posts[0])
  const [comments, setComments] = useState<Comment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [sending, setSending] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    const params = new URLSearchParams({ ruleId, postId })
    fetch(`/api/instagram/past-comments?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (!controller.signal.aborted) setComments(data.comments)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message || "Could not load comments.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [ruleId, postId, reload])

  async function send(commentId: string) {
    setSending(commentId)
    try {
      const response = await fetch("/api/instagram/past-comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruleId, postId, commentId }),
      })
      const data = await response.json()
      if (response.ok || response.status === 409 || response.status === 404) {
        setComments((current) => current.filter((comment) => comment.id !== commentId))
      }
      if (!response.ok) throw new Error(data.error)
      toast.success("Private reply sent")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the private reply.")
    } finally {
      setSending(null)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background p-3 text-sm">
      {posts.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 text-xs">
          Post or reel
          <select value={postId} onChange={(event) => {
            setLoading(true)
            setPostId(event.target.value)
          }} disabled={sending !== null}
            className="min-h-8 rounded-md border border-border bg-card px-2">
            {posts.map((id) => <option key={id} value={id}>Post {id}</option>)}
          </select>
        </label>
      )}
      {loading ? <p role="status" className="text-muted-foreground">Checking comments…</p> : error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-muted-foreground">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setReload((count) => count + 1)}>Retry</Button>
        </div>
      ) : comments.length === 0 ? <p className="text-muted-foreground">No eligible comments from the last seven days.</p> : (
        <ul className="max-h-72 divide-y overflow-y-auto">
          {comments.map((comment) => (
            <li key={comment.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0 break-words">
                <p className="text-xs text-muted-foreground">{comment.username ? `@${comment.username}` : "Instagram commenter"} · {new Date(comment.timestamp).toLocaleDateString()}</p>
                <p>{comment.text}</p>
              </div>
              <Button type="button" size="sm" variant="outline" disabled={sending !== null} onClick={() => void send(comment.id)}>
                {sending === comment.id ? "Sending…" : "Send private reply"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
