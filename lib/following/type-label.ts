import type { Following, RssHubTarget } from "@/lib/db/schema/followings"
import { RSSHUB_SOURCE_CATEGORIES, rsshubCategoryOf } from "@/lib/following/rsshub-sources"

const CHANNEL_LABELS: Partial<Record<RssHubTarget, string>> = {
  telegram: "Telegram",
  youtube: "YouTube",
}

const CATEGORY_LABELS = new Map(RSSHUB_SOURCE_CATEGORIES.map((c) => [c.key, c.label]))

export function followingTypeLabel(following: Pick<Following, "type" | "rsshubTarget">): string {
  if (following.type === "github") return "GitHub"
  if (following.type !== "rsshub") return "RSS"
  const target = following.rsshubTarget
  if (!target) return "RSSHub"
  const channel = CHANNEL_LABELS[target]
  if (channel) return channel
  const category = rsshubCategoryOf(target)
  return (category && CATEGORY_LABELS.get(category)) || "RSSHub"
}
