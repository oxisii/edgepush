import { desc, eq, gt } from "drizzle-orm"
import { followings } from "@/lib/db/schema/followings"
import { incidents, monitors } from "@/lib/db/schema/monitors"
import type { PushDb } from "@/lib/push"
import { commandDisplayName, helpText, type ParsedCommand } from "./parser"
import {
  clearMute,
  getConfirmedIncidents,
  markIncidentsConfirmed,
  setMuteUntil,
} from "./store"
import { getTimezone, zoneParts } from "@/lib/timezone"

const LIST_LIMIT = 10

function formatTime(timeZone: string, iso: string | null | undefined): string {
  if (!iso) return "未检查"
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return iso
  const parts = zoneParts(timeZone, new Date(time))
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${parts.month}/${parts.day} ${pad(parts.hour)}:${pad(parts.minute)}`
}

async function buildStatusText(db: PushDb, userId: string, timeZone: string, now: Date): Promise<string> {
  const monitorList = await db.query.monitors.findMany({
    where: eq(monitors.isActive, true),
  })
  const up = monitorList.filter((m) => m.status === "up").length
  const down = monitorList.filter((m) => m.status === "down" || m.status === "pending").length
  const followingList = await db.query.followings.findMany({
    where: eq(followings.userId, userId),
  })
  const activeTracks = followingList.filter((f) => f.status === "active").length
  const recentIncidents = await db.query.incidents.findMany({
    where: gt(incidents.startedAt, new Date(now.getTime() - 24 * 3600_000).toISOString()),
    orderBy: [desc(incidents.startedAt)],
    limit: 3,
  })
  const monitorNameById = new Map(monitorList.map((m) => [m.id, m.name]))
  const lines = [
    `监控 ${up} 正常 / ${down} 异常（共 ${monitorList.length} 个）`,
    `追踪 ${activeTracks} 个活跃（共 ${followingList.length} 个）`,
  ]
  if (recentIncidents.length > 0) {
    lines.push("最近 24 小时动态：")
    for (const inc of recentIncidents) {
      lines.push(`- ${monitorNameById.get(inc.monitorId) ?? "监控"} ${inc.status === "open" ? "故障中" : "已恢复"}（${formatTime(timeZone, inc.startedAt)}）`)
    }
  } else {
    lines.push("最近 24 小时无告警动态")
  }
  return lines.join("\n")
}

async function buildMonitorText(db: PushDb, timeZone: string): Promise<string> {
  const list = await db.query.monitors.findMany({
    where: eq(monitors.isActive, true),
    orderBy: [desc(monitors.lastCheckAt)],
    limit: LIST_LIMIT,
  })
  if (list.length === 0) return "暂无启用的监控"
  const statusLabel: Record<string, string> = { up: "正常", down: "故障", pending: "待确认", unknown: "未知" }
  const lines = [`共 ${list.length} 个监控：`]
  for (const m of list) {
    lines.push(`- ${m.name}：${statusLabel[m.status] ?? m.status}（最近 ${formatTime(timeZone, m.lastCheckAt)}）`)
  }
  return lines.join("\n")
}

async function buildTrackText(db: PushDb, userId: string): Promise<string> {
  const list = await db.query.followings.findMany({
    where: eq(followings.userId, userId),
    orderBy: [desc(followings.lastPushedAt)],
    limit: LIST_LIMIT,
  })
  if (list.length === 0) return "暂无追踪关注"
  const statusLabel: Record<string, string> = { active: "活跃", paused: "已暂停", invalid: "失效" }
  const lines = [`共 ${list.length} 个追踪：`]
  for (const f of list) {
    const latest = f.latestItemTitle ? `，最近：${f.latestItemTitle}` : ""
    lines.push(`- ${f.name}（${f.type}）：${statusLabel[f.status] ?? f.status}${latest}`)
  }
  return lines.join("\n")
}

async function buildConfirmText(db: PushDb, timeZone: string, now: Date): Promise<string> {
  const open = await db.query.incidents.findMany({
    where: eq(incidents.status, "open"),
    orderBy: [desc(incidents.startedAt)],
    limit: 50,
  })
  if (open.length === 0) return "暂无未确认告警"
  const confirmed = await getConfirmedIncidents(db)
  const pending = open.filter((inc) => !confirmed[inc.id])
  if (pending.length === 0) return "最近的告警已全部确认"
  await markIncidentsConfirmed(db, pending.map((inc) => inc.id), now)
  const monitorList = await db.query.monitors.findMany({ where: eq(monitors.isActive, true) })
  const monitorNameById = new Map(monitorList.map((m) => [m.id, m.name]))
  const lines = [`已确认 ${pending.length} 条告警：`]
  for (const inc of pending.slice(0, LIST_LIMIT)) {
    lines.push(`- ${monitorNameById.get(inc.monitorId) ?? "监控"}（${formatTime(timeZone, inc.startedAt)}）`)
  }
  return lines.join("\n")
}

export interface ExecuteResult {
  text: string
  flushStash: boolean
}

export interface ExecuteContext {
  userId: string
  now?: Date
}

export async function executeCommand(db: PushDb, command: ParsedCommand, ctx: ExecuteContext): Promise<ExecuteResult> {
  const now = ctx.now ?? new Date()
  const timeZone = await getTimezone(db)
  switch (command.name) {
    case "help":
      return { text: helpText(), flushStash: false }
    case "status":
      return { text: await buildStatusText(db, ctx.userId, timeZone, now), flushStash: false }
    case "monitor":
      return { text: await buildMonitorText(db, timeZone), flushStash: false }
    case "track":
      return { text: await buildTrackText(db, ctx.userId), flushStash: false }
    case "confirm":
      return { text: await buildConfirmText(db, timeZone, now), flushStash: false }
    case "mute": {
      if (typeof command.minutes !== "number") {
        return { text: "请带上时长，如「静默 30 分钟」「静默 1 小时」", flushStash: false }
      }
      const until = now.getTime() + command.minutes * 60_000
      await setMuteUntil(db, until)
      const parts = zoneParts(timeZone, new Date(until))
      const pad = (n: number) => String(n).padStart(2, "0")
      return {
        text: `已全局静默 ${command.minutes >= 60 ? `${command.minutes / 60} 小时` : `${command.minutes} 分钟`}，截至 ${parts.month}/${parts.day} ${pad(parts.hour)}:${pad(parts.minute)} 自动恢复，期间推送暂存补发`,
        flushStash: false,
      }
    }
    case "resume": {
      await clearMute(db)
      return { text: "已解除静默，暂存的推送会立即合并补发", flushStash: true }
    }
  }
}

export function unknownCommandText(): string {
  return `没有匹配到指令，回复「帮助」查看可用指令（${commandDisplayName("help")}）`
}
