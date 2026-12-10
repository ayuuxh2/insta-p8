type IconName = "home-01" | "workflow-square-01" | "inbox" | "ai-magic" | "chart-bar-line" | "settings-01" | "add-01" | "sidebar-left" | "sent" | "message-01" | "more-horizontal" | "moon-02" | "sun-03" | "instagram" | "arrow-up-right-01" | "logout-01"

export function WorkspaceIcon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
    <use href={`/hugeicons.svg#${name}`} />
  </svg>
}
