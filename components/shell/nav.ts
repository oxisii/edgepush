import type { ComponentType } from "react"
import {
  BellRing,
  Braces,
  CalendarClock,
  GitBranch,
  HeartPulse,
  History,
  KeyRound,
  MonitorCheck,
  Rocket,
  Rss,
  ShieldAlert,
  Wallet,
  Webhook,
  type KeylineIconProps,
} from "@/components/keyline-icons"

export type AdminNavItem = {
  /** Stable id. Adding a page is setting `href` or appending an item. */
  key: string
  label: string
  /**
   * Real route. Omitted on purpose for reserved slots: the shell skips those
   * items, so they are not links and this file does not create pages.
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
 * Admin navigation. Groups stay here even when every item is still a slot,
 * so later Opush pages (history, schedules, monitors, status, heartbeat,
 * integrations) show up by filling `href` — the shell does not need a rewrite.
 */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    key: "push",
    label: "推送",
    items: [
      { key: "endpoints", label: "接口", href: "/endpoints", icon: Braces },
      { key: "push-history", label: "推送历史", icon: History },
      { key: "schedules", label: "定时推送", href: "/schedules", icon: CalendarClock },
    ],
  },
  {
    key: "monitor",
    label: "监控",
    items: [
      { key: "monitors", label: "健康检查", href: "/monitors", icon: MonitorCheck },
      { key: "heartbeat", label: "心跳监控", href: "/monitors/heartbeats", icon: HeartPulse },
      { key: "following", label: "追踪", href: "/following", icon: Rss },
    ],
  },
  {
    key: "integrations",
    label: "集成",
    items: [
      { key: "integrations", label: "Webhook 集成", href: "/integrations", icon: Webhook },
      { key: "github", label: "GitHub", icon: GitBranch },
      { key: "vercel", label: "Vercel", icon: Rocket },
      { key: "stripe", label: "Stripe", icon: Wallet },
      { key: "sentry", label: "Sentry", icon: ShieldAlert },
    ],
  },
  {
    key: "system",
    label: "系统",
    items: [
      { key: "channels", label: "通知渠道", href: "/channels", icon: BellRing },
      { key: "mcp-keys", label: "MCP 密钥", href: "/mcp-keys", icon: KeyRound },
    ],
  },
]

export type LiveAdminNavItem = AdminNavItem & { href: string }

export type LiveAdminNavGroup = Omit<AdminNavGroup, "items"> & {
  items: LiveAdminNavItem[]
}

/** Groups and items the sidebar actually renders. Reserved slots stay in ADMIN_NAV. */
export function visibleAdminNav(groups: AdminNavGroup[] = ADMIN_NAV): LiveAdminNavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item): item is LiveAdminNavItem => Boolean(item.href)),
    }))
    .filter((group) => group.items.length > 0)
}
