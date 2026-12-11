/** 类型列展示：老关注按源地址的 RSSHub 路由识别平台，只影响展示。 */

import type { Following, RssHubTarget } from "@/lib/db/schema/followings"

const PLATFORM_LABELS: Record<RssHubTarget, string> = {
  telegram: "Telegram",
  x: "X",
  youtube: "YouTube",
}

function pathSegments(sourceUrl: string): string[] {
  const raw = sourceUrl.trim()
  if (!raw) return []
  let path = raw
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      path = new URL(raw).pathname
    } catch {
      return []
    }
  }
  const cut = path.search(/[?#]/)
  if (cut >= 0) path = path.slice(0, cut)
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.toLowerCase())
}

export function detectRsshubRouteTarget(sourceUrl: string): RssHubTarget | null {
  const segments = pathSegments(sourceUrl)
  if (segments.length === 0) return null
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i] === "telegram" && segments[i + 1] === "channel") return "telegram"
    if (segments[i] === "twitter" && segments[i + 1] === "user") return "x"
  }
  if (segments.includes("youtube")) return "youtube"
  return null
}

export function followingTypeLabel(
  following: Pick<Following, "type" | "rsshubTarget" | "sourceUrl">,
): string {
  if (following.type === "rsshub") {
    const label = following.rsshubTarget ? PLATFORM_LABELS[following.rsshubTarget] : undefined
    return label ?? "RSSHub"
  }
  if (following.type === "github") return "GitHub"
  const detected = detectRsshubRouteTarget(following.sourceUrl)
  return detected ? PLATFORM_LABELS[detected] : "RSS"
}
