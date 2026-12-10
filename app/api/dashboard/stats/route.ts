import { type NextRequest, NextResponse } from "next/server"
import { getInstagramSession } from "@/lib/instagram-session"
import { getSupabaseServerClient } from "@/lib/supabase-server"

const dayMs = 86_400_000
const weekMs = dayMs * 7

async function getOverviewActivity(
    countBetween: (table: "messages" | "conversations", start: number, end: number) => Promise<number>,
) {
    const now = Date.now()
    const today = Math.floor(now / dayMs) * dayMs
    const start = today - 6 * dayMs
    const dailyCounts = Array.from({ length: 7 }, async (_, index) => {
        const day = start + index * dayMs
        const count = await countBetween("messages", day, Math.min(day + dayMs, now))
        return { date: new Date(day).toISOString().slice(0, 10), count }
    })
    // Compare the same elapsed part of each period when today is still in progress.
    const [activity, previousMessages, newConversations, previousConversations] = await Promise.all([
        Promise.all(dailyCounts),
        countBetween("messages", start - weekMs, now - weekMs),
        countBetween("conversations", start, now),
        countBetween("conversations", start - weekMs, now - weekMs),
    ])
    return {
        activity,
        trends: {
            messagesSent: activity.reduce((total, day) => total + day.count, 0) - previousMessages,
            newConversations: newConversations - previousConversations,
        },
    }
}

export async function GET(request: NextRequest) {
    try {
        const userId = await getInstagramSession(request)
        if (!userId || request.nextUrl.searchParams.get("userId") !== userId) {
            return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
        }

        const supabase = await getSupabaseServerClient()

        // 1. Total Automations
        const automationsQuery = supabase
            .from("automations")
            .select("id, name, trigger_source, is_active", { count: "exact" })
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(4)

        // 2. Active Triggers
        const activeQuery = supabase
            .from("automations")
            .select("*", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("is_active", true)

        const countConversations = () => supabase
            .from("conversations")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)

        const countSent = () => supabase
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("is_from_instagram", false)

        // 5. Recent Activity (Last 5 messages sent by bot)
        const recentQuery = supabase
            .from("messages")
            .select("id, content, created_at, sender_username, conversation_id, recipient:conversations!inner(recipient_username)")
            .eq("user_id", userId)
            .eq("is_from_instagram", false)
            .eq("recipient.user_id", userId)
            .order("created_at", { ascending: false })
            .limit(5)

        async function countBetween(table: "messages" | "conversations", start: number, end: number) {
            const query = table === "messages" ? countSent() : countConversations()
            const { count, error } = await query
                .gte("created_at", new Date(start).toISOString())
                .lt("created_at", new Date(end).toISOString())
            if (error) throw error
            return count ?? 0
        }

        const overview = request.nextUrl.searchParams.get("view") === "overview"
        const [results, overviewData] = await Promise.all([
            Promise.all([automationsQuery, activeQuery, countConversations(), countSent(), recentQuery]),
            overview ? getOverviewActivity(countBetween) : null,
        ])
        const failed = results.find(result => result.error)
        if (failed?.error) throw failed.error
        const [
            { count: automationsCount, data: recentAutomations },
            { count: activeTriggersCount },
            { count: audienceCount },
            { count: messagesSentCount },
            { data: recentMessages },
        ] = results

        return NextResponse.json({
            metrics: {
                totalAutomations: automationsCount || 0,
                activeTriggers: activeTriggersCount || 0,
                audienceReached: audienceCount || 0,
                messagesSent: messagesSentCount || 0,
            },
            recentActivity: recentMessages || [],
            recentAutomations: recentAutomations || [],
            activity: overviewData?.activity ?? [],
            trends: overviewData?.trends ?? null,
        })
    } catch (error) {
        console.error("[v0] Dashboard Stats error:", error)
        return NextResponse.json({ error: "Failed to fetch stats" }, { status: 500 })
    }
}
