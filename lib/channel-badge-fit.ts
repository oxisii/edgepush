
export const CHANNEL_BADGE_GAP = 6
export const CHANNEL_BADGE_ELLIPSIS_WIDTH = 28
export const CHANNEL_BADGE_MIN_WIDTH = 44

export interface ChannelBadgeFitOptions {
  gap?: number
  ellipsisWidth?: number
  minWidth?: number
}

export interface ChannelBadgeFit {
  widths: number[]
  hiddenCount: number
  ellipsis: boolean
}

export function fitChannelBadges(
  widths: number[],
  available: number,
  options: ChannelBadgeFitOptions = {},
): ChannelBadgeFit {
  const gap = options.gap ?? CHANNEL_BADGE_GAP
  const ellipsisWidth = options.ellipsisWidth ?? CHANNEL_BADGE_ELLIPSIS_WIDTH
  const minWidth = options.minWidth ?? CHANNEL_BADGE_MIN_WIDTH

  if (widths.length === 0) return { widths: [], hiddenCount: 0, ellipsis: false }

  const natural = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1)
  if (available >= natural) return { widths: widths.slice(), hiddenCount: 0, ellipsis: false }

  const budget = available - ellipsisWidth - gap
  if (budget < minWidth) return { widths: [], hiddenCount: widths.length, ellipsis: true }

  const placed: number[] = []
  let used = 0
  for (const width of widths) {
    const separator = placed.length > 0 ? gap : 0
    const room = budget - used - separator
    if (room >= width) {
      placed.push(width)
      used += separator + width
      continue
    }
    if (room >= minWidth) {
      placed.push(room)
      used += separator + room
    }
    break
  }

  if (placed.length === 0) return { widths: [], hiddenCount: widths.length, ellipsis: true }

  const hiddenCount = widths.length - placed.length
  if (hiddenCount > 0) return { widths: placed, hiddenCount, ellipsis: true }

  const slack = available - used
  const last = placed.length - 1
  if (slack > 0 && placed[last] < widths[last]) {
    placed[last] = Math.min(widths[last], placed[last] + slack)
  }
  return { widths: placed, hiddenCount: 0, ellipsis: false }
}
