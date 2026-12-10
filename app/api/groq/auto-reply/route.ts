import { type NextRequest, NextResponse } from "next/server"
import { getInstagramSession } from "@/lib/instagram-session"
import { resolveEndpoint } from "@/lib/ai-reply"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function GET(request: NextRequest) {
  const userId = await getInstagramSession(request)
  if (!userId || request.nextUrl.searchParams.get("userId") !== userId) {
      return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
  }

  const supabase = await getSupabaseServerClient()
  const { data, error } = await supabase
    .from("users")
    .select("groq_auto_reply_enabled, ai_context, groq_api_key, ai_base_url, ai_model")
    .eq("id", userId)
    .single()

  if (error || !data) return NextResponse.json({ enabled: false, ai_context: "", has_api_key: false, ai_base_url: "", ai_model: "" })
  return NextResponse.json({
    enabled: data.groq_auto_reply_enabled ?? false,
    ai_context: data.ai_context ?? "",
    has_api_key: Boolean(data.groq_api_key),
    ai_base_url: data.ai_base_url ?? "",
    ai_model: data.ai_model ?? "",
  })
}

export async function PUT(request: NextRequest) {
  const owner = await getInstagramSession(request)
  const body = await request.json().catch(() => null)
  if (!body || !owner || body.userId !== owner) {
    return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
  }
  const { userId, enabled, ai_context, groq_api_key, ai_base_url, ai_model } = body
  if (typeof ai_base_url === "string" && ai_base_url.trim() && !resolveEndpoint(ai_base_url)) {
    return NextResponse.json({ error: "Choose a configured AI provider" }, { status: 400 })
  }

  const supabase = await getSupabaseServerClient()
  const update: Record<string, unknown> = {}
  if (typeof enabled === "boolean") update.groq_auto_reply_enabled = enabled
  if (typeof ai_context === "string") update.ai_context = ai_context
  if (typeof groq_api_key === "string") update.groq_api_key = groq_api_key || null
  if (typeof ai_base_url === "string") update.ai_base_url = ai_base_url || null
  if (typeof ai_model === "string") update.ai_model = ai_model || null

  const { error } = await supabase.from("users").update(update).eq("id", userId)
  if (error) return NextResponse.json({ error: "Could not save AI settings" }, { status: 500 })
  return NextResponse.json({ ok: true })
}
