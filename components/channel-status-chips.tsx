"use client"

import * as React from "react"
import {
  CHANNEL_BADGE_ELLIPSIS_WIDTH,
  CHANNEL_BADGE_GAP,
  CHANNEL_BADGE_MIN_WIDTH,
  fitChannelBadges,
  type ChannelBadgeFit,
} from "@/lib/channel-badge-fit"
import type { ChannelStatusChip } from "@/lib/channel-status"
import { cn } from "@/lib/utils"

const CHIP_TONE_CLASS: Record<ChannelStatusChip["tone"], string> = {
  success: "kumo-badge-success",
  pending: "kumo-badge-pending",
  idle: "kumo-badge-neutral",
}

export function chipToneClass(tone: ChannelStatusChip["tone"]): string {
  return `kumo-badge ${CHIP_TONE_CLASS[tone]}`
}

interface MeasuredLayout {
  fit: ChannelBadgeFit
  naturals: number[]
}

function sameLayout(prev: MeasuredLayout | null, next: MeasuredLayout): boolean {
  if (prev === null) return false
  if (
    prev.fit.hiddenCount !== next.fit.hiddenCount ||
    prev.fit.widths.length !== next.fit.widths.length ||
    prev.naturals.length !== next.naturals.length
  ) {
    return false
  }
  return (
    prev.fit.widths.every((width, index) => Math.abs(width - next.fit.widths[index]) < 0.5) &&
    prev.naturals.every((width, index) => Math.abs(width - next.naturals[index]) < 0.5)
  )
}

export function ChannelStatusChips({
  chips,
  className,
}: {
  chips: ChannelStatusChip[]
  className?: string
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const measureRef = React.useRef<HTMLDivElement | null>(null)
  const [layout, setLayout] = React.useState<MeasuredLayout | null>(null)

  const labels = chips.map((chip) => chip.label).join("\u0001")
  const measure = React.useCallback(() => {
    const container = containerRef.current
    const layer = measureRef.current
    if (!container || !layer) return
    const naturals = Array.from(layer.children)
      .slice(0, layer.children.length - 1)
      .map((node) => node.getBoundingClientRect().width)
    const fit = fitChannelBadges(naturals, container.clientWidth, {
      gap: CHANNEL_BADGE_GAP,
      ellipsisWidth: CHANNEL_BADGE_ELLIPSIS_WIDTH,
      minWidth: CHANNEL_BADGE_MIN_WIDTH,
    })
    const next = { fit, naturals }
    setLayout((prev) => (sameLayout(prev, next) ? prev : next))
  }, [labels])

  React.useLayoutEffect(() => {
    measure()
    const container = containerRef.current
    const layer = measureRef.current
    if (!container || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    if (layer) observer.observe(layer)
    return () => observer.disconnect()
  }, [measure])

  if (chips.length === 0) return null

  const visibleCount = layout ? layout.fit.widths.length : chips.length
  const visible = chips.slice(0, visibleCount)
  const hidden = layout ? chips.slice(visibleCount) : []

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative flex h-5 w-full min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-hidden",
        className,
      )}
    >
      <div
        ref={measureRef}
        aria-hidden
        className="pointer-events-none invisible absolute left-0 top-0 flex w-max items-center gap-1.5"
      >
        {chips.map((chip) => (
          <span key={chip.key} className="kumo-badge kumo-badge-neutral whitespace-nowrap">
            {chip.label}
          </span>
        ))}
        <span className="kumo-badge kumo-badge-neutral whitespace-nowrap">…</span>
      </div>
      {visible.map((chip, index) => {
        const width = layout?.fit.widths[index]
        return (
          <span
            key={chip.key}
            className={cn(chipToneClass(chip.tone), "shrink-0")}
            style={width === undefined ? undefined : { maxWidth: width }}
            title={chip.detail}
          >
            <span className="min-w-0 truncate">{chip.label}</span>
          </span>
        )
      })}
      {hidden.length > 0 ? (
        <span
          className="kumo-badge kumo-badge-neutral shrink-0"
          title={hidden.map((chip) => `${chip.label}：${chip.detail}`).join("\n")}
        >
          …
        </span>
      ) : null}
    </div>
  )
}

export function ChannelStatusChipList({
  chips,
  className,
}: {
  chips: ChannelStatusChip[]
  className?: string
}) {
  if (chips.length === 0) return null
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
      {chips.map((chip) => (
        <span key={chip.key} className={chipToneClass(chip.tone)} title={chip.detail}>
          {chip.label}
        </span>
      ))}
    </div>
  )
}
