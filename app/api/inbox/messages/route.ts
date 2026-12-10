import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getInstagramSession } from "@/lib/instagram-session"

export async function GET(request: NextRequest) {
    try {
        const userId = await getInstagramSession(request)
        if (!userId) return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
        const conversationId = request.nextUrl.searchParams.get("conversationId")
        if (!conversationId) return NextResponse.json({ error: "Missing conversationId" }, { status: 400 })

        const supabase = await getSupabaseServerClient()
        const { data: conversation, error: lookupError } = await supabase.from("conversations")
            .select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle()
        if (lookupError) throw lookupError
        if (!conversation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 })

        // Fetch messages for this conversation
        const { data: messages, error } = await supabase
            .from("messages")
            .select("*")
            .eq("conversation_id", conversationId)
            .eq("user_id", userId)
            .order("created_at", { ascending: true })

        if (error) throw error

        return NextResponse.json(messages)
    } catch (error) {
        console.error("[Inbox] Messages GET error:", error)
        return NextResponse.json({ error: "Failed to fetch messages" }, { status: 500 })
    }
}
