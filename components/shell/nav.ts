import type { LucideIcon } from "lucide-react"
import {
  Activity,
  Bug,
  Clock,
  CreditCard,
  Github,
  HeartPulse,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  Plug,
  Radio,
  Webhook,
} from "lucide-react"

export type AdminNavItem = {
  /** Stable id. Adding a page is setting `href` or appending an item. */
  key: string
  label: string
  /**
   * Real route. Omitted on purpose for reserved slots: the shell skips those
   * items, so they are not links and this file does not create pages.
   */
  href?: string
  icon: LucideIcon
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
      { key: "endpoints", label: "接口", href: "/admin/endpoints", icon: KeyRound },
      { key: "endpoint-groups", label: "接口组", icon: Layers },
      { key: "push-history", label: "推送历史", icon: History },
      { key: "schedules", label: "定时推送", href: "/admin/schedules", icon: Clock },
    ],
  },
  {
    key: "monitor",
    label: "监控",
    items: [
      { key: "monitors", label: "监控", href: "/admin/monitors", icon: Activity },
      { key: "status", label: "状态页", href: "/status", icon: Radio },
      { key: "heartbeat", label: "心跳", href: "/admin/monitors/heartbeats", icon: HeartPulse },
    ],
  },
  {
    key: "integrations",
    label: "集成",
    items: [
      { key: "integrations", label: "Webhook 集成", href: "/admin/integrations", icon: Plug },
      { key: "github", label: "GitHub", icon: Github },
      { key: "vercel", label: "Vercel", icon: Webhook },
      { key: "stripe", label: "Stripe", icon: CreditCard },
      { key: "sentry", label: "Sentry", icon: Bug },
    ],
  },
  {
    key: "system",
    label: "系统",
    items: [
      { key: "channels", label: "渠道", href: "/admin/channels", icon: LayoutGrid },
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
