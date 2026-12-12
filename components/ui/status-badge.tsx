import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export type StatusTone = "success" | "pending" | "idle"

const TONE_CLASS: Record<StatusTone, string> = {
  success: "kumo-status-success",
  pending: "kumo-status-pending",
  idle: "kumo-status-idle",
}

interface StatusBadgeProps {
  tone?: StatusTone
  className?: string
  children: ReactNode
}

export function StatusBadge({ tone = "idle", className, children }: StatusBadgeProps) {
  return (
    <span className={cn("kumo-status", TONE_CLASS[tone], className)}>
      <span className="kumo-status-dot" aria-hidden="true" />
      {children}
    </span>
  )
}
