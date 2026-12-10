import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { decryptInstagramToken } from "@/lib/instagram-credentials"
import { getInstagramAccount, getInstagramSession } from "@/lib/instagram-session"

export async function GET(request: NextRequest) {
    try {
        const userId = await getInstagramSession(request)
        if (!userId || request.nextUrl.searchParams.get("userId") !== userId) {
            return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
        }
        const { data, error } = await getSupabaseServerClient().from("ice_breakers").select("*")
            .eq("user_id", userId).order("created_at", { ascending: true })
        if (error) throw error
        return NextResponse.json(data)
    } catch {
        return NextResponse.json({ error: "Could not load ice breakers" }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    try {
        const account = await getInstagramAccount(request)
        const body = await request.json().catch(() => null)
        if (!account || body?.userId !== account.userId) {
            return NextResponse.json({ error: "Connect Instagram" }, { status: 401 })
        }
        const { iceBreakers } = body
        if (!Array.isArray(iceBreakers) || iceBreakers.length > 4 || iceBreakers.some((item) =>
            typeof item?.question !== "string" || typeof item?.response !== "string")) {
            return NextResponse.json({ error: "Invalid ice breakers" }, { status: 400 })
        }

        const db = getSupabaseServerClient()
        const { data: user, error: credentialError } = await db.from("users").select("access_token,token_expires_at")
            .eq("id", account.userId).eq("connection_id", account.connectionId).maybeSingle()
        if (credentialError) throw credentialError
        const token = user && Date.parse(user.token_expires_at) > Date.now()
            ? decryptInstagramToken(user.access_token, account.userId, account.connectionId) : null
        if (!token) return NextResponse.json({ error: "Reconnect Instagram to update ice breakers" }, { status: 401 })

        const { data: rows, error } = await db.rpc("replace_instagram_ice_breakers", {
            p_owner_id: account.userId, p_connection_id: account.connectionId, p_items: iceBreakers,
        })
        if (error) throw error
        const ice_breakers = rows.map((row: { id: string; question: string }) => ({
            question: row.question, payload: "ICE_BREAKER_" + row.id,
        }))
        try {
            const response = await fetch("https://graph.instagram.com/v21.0/me/messenger_profile", {
                method: "POST",
                headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: JSON.stringify({ ice_breakers, platform: "instagram" }),
                redirect: "error",
                signal: AbortSignal.timeout(8_000),
            })
            const result = await response.json()
            if (!response.ok || result?.error) throw new Error("Instagram sync failed")
        } catch {
            return NextResponse.json({ success: true, data: rows, warning: "Saved to the app. Instagram sync failed." })
        }
        return NextResponse.json({ success: true, data: rows })
    } catch {
        return NextResponse.json({ error: "Could not update ice breakers" }, { status: 500 })
    }
}
