"use client"

import { useEffect, useRef, useState } from "react"
import { Info } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

// 悬停意图延迟：停留一会儿才打开，快速路过不触发
const OPEN_DELAY = 120
// 关闭延迟：覆盖触发器与浮窗之间 4px 间隙的穿越，以及边缘微动
const CLOSE_DELAY = 250

export function InfoHint({
  label = "说明",
  children,
}: {
  label?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const openTimer = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  // 关闭后 Radix 会把焦点交还给触发器，这次焦点不能再次触发打开
  const skipNextFocus = useRef(false)

  const clearOpenTimer = () => {
    if (openTimer.current !== null) window.clearTimeout(openTimer.current)
    openTimer.current = null
  }

  const clearCloseTimer = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = null
  }

  useEffect(
    () => () => {
      clearOpenTimer()
      clearCloseTimer()
    },
    [],
  )

  const close = () => {
    skipNextFocus.current = true
    setOpen(false)
  }

  const holdOpen = () => {
    skipNextFocus.current = false
    clearCloseTimer()
    if (open || openTimer.current !== null) return
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null
      setOpen(true)
    }, OPEN_DELAY)
  }

  const release = () => {
    clearOpenTimer()
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      close()
    }, CLOSE_DELAY)
  }

  // 仅键盘聚焦（:focus-visible）才打开；鼠标/触屏点按走 Radix 的 click 切换
  const focusOpen = (e: React.FocusEvent) => {
    if (skipNextFocus.current) {
      skipNextFocus.current = false
      return
    }
    if (!e.currentTarget.matches(":focus-visible")) return
    clearOpenTimer()
    clearCloseTimer()
    setOpen(true)
  }

  // 焦点在触发器与浮窗之间移动时不算离开，避免点按后焦点进浮窗又被关掉
  const blurRelease = (e: React.FocusEvent) => {
    const to = e.relatedTarget as HTMLElement | null
    if (to && to.closest("[data-radix-popper-content-wrapper]")) return
    release()
  }

  const handleOpenChange = (next: boolean) => {
    clearOpenTimer()
    clearCloseTimer()
    if (next) setOpen(true)
    else close()
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-kumo-fill-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={label}
          onMouseEnter={holdOpen}
          onMouseLeave={release}
          onFocus={focusOpen}
          onBlur={blurRelease}
        >
          <Info className="h-3.5 w-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[80] text-sm leading-6"
        onMouseEnter={holdOpen}
        onMouseLeave={release}
        onFocus={focusOpen}
        onBlur={blurRelease}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
