import { type NextRequest, NextResponse } from "next/server"
import { clearInstagramSession, isInstagramSameOrigin } from "@/lib/instagram-session"

export function POST(request: NextRequest) {
  if (!isInstagramSameOrigin(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const response = new NextResponse(null, { status: 204 })
  clearInstagramSession(response)
  return response
}
