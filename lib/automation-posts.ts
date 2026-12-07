export const MAX_AUTOMATION_POSTS = 24

export function automationPostIds(value?: string | null): string[] {
  return [...new Set((value || "").split(",").map((id) => id.trim()).filter(Boolean))]
}

export function parseAutomationPosts(value: unknown): string | null {
  if (value == null || value === "") return null
  if (typeof value !== "string") throw new Error("Invalid Instagram post IDs")

  const ids = automationPostIds(value)
  if (!ids.length || ids.length > MAX_AUTOMATION_POSTS || ids.some((id) => !/^\d{1,32}$/.test(id))) {
    throw new Error(`Choose up to ${MAX_AUTOMATION_POSTS} valid Instagram posts or reels`)
  }
  return ids.join(",")
}
