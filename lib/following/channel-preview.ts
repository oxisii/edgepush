export const CHANNEL_PREVIEW_LIMIT = 2

export interface ChannelPreview<T> {
  shown: T[]
  hidden: T[]
}

export function splitChannelPreview<T>(
  items: T[],
  limit = CHANNEL_PREVIEW_LIMIT,
): ChannelPreview<T> {
  if (items.length <= limit) return { shown: items, hidden: [] }
  return { shown: items.slice(0, limit), hidden: items.slice(limit) }
}

export function channelNamesPreview(names: string[], limit = CHANNEL_PREVIEW_LIMIT): string {
  const { shown, hidden } = splitChannelPreview(names, limit)
  if (shown.length === 0) return ""
  const text = shown.join("、")
  return hidden.length > 0 ? `${text}…` : text
}
