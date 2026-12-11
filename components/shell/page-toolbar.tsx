import * as React from "react"

import { Button, type ButtonProps } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function PageToolbar({
  start,
  actions,
  className,
}: {
  start?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-col gap-2 sm:min-h-10 sm:flex-row sm:items-center sm:gap-3",
        className,
      )}
    >
      {start}
      {actions ? (
        <div className="flex flex-wrap items-center justify-end gap-2 sm:ml-auto sm:shrink-0">
          {actions}
        </div>
      ) : null}
    </div>
  )
}

export function ToolbarButton({ className, ...props }: ButtonProps) {
  return <Button size="sm" className={cn("shrink-0", className)} {...props} />
}

export function ToolbarSecondaryButton({ className, ...props }: ButtonProps) {
  return (
    <Button size="sm" variant="outline" className={cn("shrink-0", className)} {...props} />
  )
}
