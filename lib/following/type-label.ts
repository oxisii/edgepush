/** 类型列展示：老关注按源地址的 RSSHub 路由识别平台，只影响展示。 */

import type { Following, RssHubTarget } from "@/lib/db/schema/followings"

/** 类型列显示的来源名（rsshubTarget → 展示名） */
const PLATFORM_LABELS: Record<RssHubTarget, string> = {
  telegram: "Telegram",
  youtube: "YouTube",
  appstore: "App Store",
  apkpure: "APKPure",
  firefox: "Firefox",
  ipsw: "IPSW.me",
  miui: "MIUI",
  androidsdk: "Android SDK Platform Tools",
  hko: "香港天文台",
  jma: "日本气象厅",
  tqyb: "广东天气",
  typhoon121: "深圳台风网",
  outagereport: "Outage.Report",
  bbc: "BBC",
  reuters: "路透",
  engadget: "Engadget",
  "9to5": "9To5",
  nhk: "NHK",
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
