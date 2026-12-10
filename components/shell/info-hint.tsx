"use client"

import { useRef, useState } from "react"
import { Info } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export function InfoHint({
  label = "说明",
  children,
}: {
  label?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)

  const holdOpen = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    setOpen(true)
  }

  const release = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpen(false), 140)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-kumo-fill-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={label}
          onMouseEnter={holdOpen}
          onMouseLeave={release}
          onFocus={holdOpen}
          onBlur={release}
        >
          <Info className="h-3.5 w-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[80] text-sm leading-6"
        onMouseEnter={holdOpen}
        onMouseLeave={release}
        onFocus={holdOpen}
        onBlur={release}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
