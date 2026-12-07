import { NextResponse } from "next/server"
import { clearInstagramSession } from "@/lib/instagram-session"

export function POST() {
  const response = new NextResponse(null, { status: 204 })
  clearInstagramSession(response)
  return response
}
