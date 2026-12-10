"use client"

import { createPortal } from "react-dom"
import { InfoHint } from "@/components/shell/info-hint"
import { useShellSlots } from "@/components/shell/shell-slots"
import { cn } from "@/lib/utils"

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  className?: string
}) {
  const slots = useShellSlots()
  const titleNode = (
    <div className="flex w-full min-w-0 items-center gap-1.5">
      <h1 className="truncate text-lg font-semibold leading-7 text-foreground sm:text-xl">
        {title}
      </h1>
      {description ? <InfoHint>{description}</InfoHint> : null}
    </div>
  )
  const actionsNode = actions ? (
    <div className="flex shrink-0 items-center gap-2">{actions}</div>
  ) : null

  if (slots) {
    if (!slots.title) return null
    return (
      <>
        {createPortal(titleNode, slots.title)}
        {actionsNode && slots.actions ? createPortal(actionsNode, slots.actions) : null}
      </>
    )
  }

  return (
    <div
      className={cn(
        "mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">{titleNode}</div>
      {actionsNode}
    </div>
  )
}
