import { createHash } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { isInstagramId } from "@/lib/instagram-session"
import { readMetaSignedRequest } from "@/lib/instagram-signatures"
import { getSupabaseServerClient } from "@/lib/supabase-server"

export async function POST(request: NextRequest) {
  const signedRequest = (await request.formData().catch(() => null))?.get("signed_request")
  const payload = readMetaSignedRequest(signedRequest)
  if (typeof signedRequest !== "string" || !isInstagramId(payload?.user_id)) {
    return NextResponse.json({ error: "Invalid signed request" }, { status: 401 })
  }
  const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI
  if (!redirectUri) return NextResponse.json({ error: "Deletion callback is unconfigured" }, { status: 503 })

  const { data: code, error } = await getSupabaseServerClient().rpc("delete_instagram_account", {
    p_owner_id: payload.user_id,
    p_request_hash: createHash("sha256").update(signedRequest).digest("hex"),
  })
  if (error || typeof code !== "string") {
    return NextResponse.json({ error: "Deletion could not complete" }, { status: 503 })
  }
  const url = new URL("/api/instagram/delete-data", redirectUri)
  url.searchParams.set("confirmation_code", code)
  return NextResponse.json({ url: url.toString(), confirmation_code: code })
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("confirmation_code")
  if (!code || !/^[a-f0-9-]{36}$/.test(code)) return new NextResponse("Confirmation not found", { status: 404 })
  const { data, error } = await getSupabaseServerClient().from("instagram_deletion_receipts")
    .select("confirmation_code").eq("confirmation_code", code).maybeSingle()
  if (error) return new NextResponse("Confirmation temporarily unavailable", { status: 503 })
  if (!data) return new NextResponse("Confirmation not found", { status: 404 })
  return new NextResponse("Instagram data deletion completed.", { headers: { "Cache-Control": "no-store" } })
}
