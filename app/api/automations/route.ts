import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getInstagramSession } from "@/lib/instagram-session"
import { parseAutomationPosts } from "@/lib/automation-posts"

function unauthorized() {
  return NextResponse.json({ error: "Sign in to Instagram again to manage automations." }, { status: 401 })
}

function readJson(request: NextRequest) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null
  return request.json().catch(() => null)
}

export async function GET(request: NextRequest) {
  try {
    const userId = await getInstagramSession(request)
    if (!userId || request.nextUrl.searchParams.get("userId") !== userId) return unauthorized()

    const supabase = await getSupabaseServerClient()

    // STABLE FIX: Fetch rules by the Login ID (userId) directly.
    // We stop caring about the shifting Business ID here.
    const { data, error } = await supabase
      .from("automations")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })

    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations GET error:", error)
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const owner = await getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { userId, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body
    if (userId !== owner) return unauthorized()

    if (!userId || !name || !trigger_value || !content || !trigger_source) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    // Validate trigger_source
    if (!['comment', 'dm', 'story'].includes(trigger_source)) {
      return NextResponse.json({ error: "Invalid trigger source" }, { status: 400 })
    }

    let postIds: string | null
    try {
      postIds = parseAutomationPosts(specific_media_id)
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }

    const supabase = await getSupabaseServerClient()

    // STABLE FIX: Always save to the Login ID
    const finalTriggerValue =
      trigger_type === "postback"
        ? `PAYLOAD_${Date.now()}_${Math.random().toString(36).substring(7)}`
        : trigger_value.toLowerCase()

    const { data, error } = await supabase
      .from("automations")
      .insert({
        user_id: userId,
        name,
        trigger_source,
        trigger_type: trigger_type || "keyword",
        trigger_value: finalTriggerValue,
        response_type: "pro",
        response_content: content,
        is_active: true,
        specific_media_id: postIds,
      })
      .select()
      .single()

    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations POST error:", error)
    return NextResponse.json({ error: "Failed to create" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const owner = await getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const id = request.nextUrl.searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })
    const supabase = await getSupabaseServerClient()
    const { error } = await supabase.from("automations").delete().eq("id", id).eq("user_id", owner)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[v0] Automations DELETE error:", error)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const owner = await getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body

    if (!id || !name || !trigger_value || !content) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    // Validate trigger_source if provided
    if (trigger_source && !['comment', 'dm', 'story'].includes(trigger_source)) {
      return NextResponse.json({ error: "Invalid trigger source" }, { status: 400 })
    }

    let postIds: string | null
    try {
      postIds = parseAutomationPosts(specific_media_id)
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }

    const supabase = await getSupabaseServerClient()

    const updateData: any = {
      name,
      trigger_type: trigger_type || "keyword",
      trigger_value: trigger_value.toLowerCase(),
      response_content: content,
      specific_media_id: postIds,
    }

    // Only update trigger_source if provided
    if (trigger_source) {
      updateData.trigger_source = trigger_source
    }

    const { data, error } = await supabase
      .from("automations")
      .update(updateData)
      .eq("id", id)
      .eq("user_id", owner)
      .select()
      .single()

    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PUT error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const owner = await getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, is_active, action } = body
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    const supabase = await getSupabaseServerClient()

    if (action === "duplicate") {
      const { data: original, error: fetchError } = await supabase
        .from("automations")
        .select("*")
        .eq("id", id)
        .eq("user_id", owner)
        .single()
      if (fetchError || !original) return NextResponse.json({ error: "Not found" }, { status: 404 })

      const { id: _id, created_at, updated_at, ...rest } = original
      const { data, error } = await supabase
        .from("automations")
        .insert({ ...rest, name: `${original.name} (copy)`, is_active: false })
        .select()
        .single()
      if (error) throw error
      return NextResponse.json(data)
    }

    if (typeof is_active !== "boolean") {
      return NextResponse.json({ error: "Missing is_active" }, { status: 400 })
    }

    const { data, error } = await supabase
      .from("automations")
      .update({ is_active })
      .eq("id", id)
      .eq("user_id", owner)
      .select()
      .single()

    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PATCH error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}
