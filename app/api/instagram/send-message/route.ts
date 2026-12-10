import type { NextRequest } from "next/server"
import { sendInboxReply } from "@/lib/inbox-reply"

export function POST(request: NextRequest) {
  return sendInboxReply(request, true)
}
