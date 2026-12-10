import type { Automation } from "@/lib/types"

type TriggerDetails = {
  filter: string
  label: string
  title: string
  detail: string
  icon: "message-01" | "sent" | "instagram"
}

export const automationTriggers = {
  comment: { filter: "Comments", label: "Comment", title: "Post or reel comment", detail: "Reply when someone comments on your content.", icon: "message-01" },
  dm: { filter: "DMs", label: "Direct message", title: "Direct message", detail: "Reply when a message matches a keyword.", icon: "sent" },
  story: { filter: "Stories", label: "Story interaction", title: "Story interaction", detail: "Reply to a mention, reaction or story reply.", icon: "instagram" },
} as const satisfies Record<Automation["trigger_source"], TriggerDetails>
