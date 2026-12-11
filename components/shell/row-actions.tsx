"use client"

import { MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export type RowAction = {
  label: string
  onSelect: () => void
  danger?: boolean
}

export function RowActions({
  actions,
  className,
}: {
  actions: RowAction[]
  className?: string
}) {
  if (actions.length === 0) return null

  return (
    <>
      <div className={cn("hidden items-center justify-end gap-2 lg:flex", className)}>
        {actions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant={action.danger ? "destructive" : "outline"}
            onClick={action.onSelect}
          >
            {action.label}
          </Button>
        ))}
      </div>
      <div className={cn("flex justify-end lg:hidden", className)}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-9 w-9 p-0">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {actions.map((action) => (
              <DropdownMenuItem
                key={action.label}
                className={action.danger ? "text-kumo-text-danger" : undefined}
                onClick={action.onSelect}
              >
                {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
