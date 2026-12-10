import type { ComponentType } from "react"
import {
  BellRing,
  Braces,
  CalendarClock,
  HeartPulse,
  KeyRound,
  LayerBoxes,
  MonitorCheck,
  Rss,
  Webhook,
  type KeylineIconProps,
} from "@/components/keyline-icons"

export type AdminNavItem = {
  /** Stable id. Adding a page is setting `href` or appending an item. */
  key: string
  label: string
  /**
   * Real route. Optional so a reserved slot can be listed before its page
   * exists: the shell skips items without `href`, so they are not links and
   * this file does not create pages.
   */
  href?: string
  icon: ComponentType<KeylineIconProps>
}

export type AdminNavGroup = {
  key: string
  label: string
  items: AdminNavItem[]
}

/**
 * Admin navigation. Three groups, nine entries: 监控 (health checks, heartbeats,
 * following, status page), 推送 (endpoints, channels, schedules) and 集成
 * (webhook integrations, MCP keys). Grouping and entry placement only — every
 * page keeps its own route and behavior.
 */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    key: "monitor",
    label: "监控",
    items: [
      { key: "monitors", label: "健康检查", href: "/monitors", icon: MonitorCheck },
      { key: "heartbeat", label: "心跳监控", href: "/monitors/heartbeats", icon: HeartPulse },
      { key: "following", label: "追踪", href: "/following", icon: Rss },
      { key: "status", label: "状态页", href: "/status", icon: LayerBoxes },
    ],
  },
  {
    key: "push",
    label: "推送",
    items: [
      { key: "endpoints", label: "接口", href: "/endpoints", icon: Braces },
      { key: "channels", label: "通知渠道", href: "/channels", icon: BellRing },
      { key: "schedules", label: "定时推送", href: "/schedules", icon: CalendarClock },
    ],
  },
  {
    key: "integrations",
    label: "集成",
    items: [
      { key: "integrations", label: "Webhook 集成", href: "/integrations", icon: Webhook },
      { key: "mcp-keys", label: "MCP 密钥", href: "/mcp-keys", icon: KeyRound },
    ],
  },
]

export type LiveAdminNavItem = AdminNavItem & { href: string }

export type LiveAdminNavGroup = Omit<AdminNavGroup, "items"> & {
  items: LiveAdminNavItem[]
}

/** Groups and items the sidebar actually renders; items without `href` are skipped. */
export function visibleAdminNav(groups: AdminNavGroup[] = ADMIN_NAV): LiveAdminNavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item): item is LiveAdminNavItem => Boolean(item.href)),
    }))
    .filter((group) => group.items.length > 0)
}
