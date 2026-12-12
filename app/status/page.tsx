import Link from "next/link"
import { getDb } from "@/lib/db"
import { getStatusPageData } from "@/lib/monitors/status"
import { Logo } from "@/components/brand/logo"
import { TablePanel } from "@/components/shell/table-panel"
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { formatDate } from "@/lib/utils"
import { getTimezone } from "@/lib/timezone"

export const dynamic = "force-dynamic"

const TYPE_LABELS: Record<string, string> = {
  http: "网站",
  tcp: "TCP 端口",
  dns: "DNS 记录",
  api: "多步 API",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  up: { label: "正常", cls: "kumo-badge kumo-badge-success" },
  down: { label: "故障", cls: "kumo-badge" },
  pending: { label: "复查中", cls: "kumo-badge kumo-badge-neutral" },
  unknown: { label: "未知", cls: "kumo-badge kumo-badge-neutral" },
}

function fmtPercent(p: number | null) {
  return p === null ? "—" : `${p}%`
}

function fmtDuration(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "—"
  if (seconds < 60) return `${seconds} 秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分钟`
  return `${Math.floor(seconds / 86400)} 天`
}

export default async function StatusPage() {
  const db = getDb()
  const tz = await getTimezone(db)
  const data = await getStatusPageData(db)

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="kumo-mobile-topbar sticky top-0 z-40 flex h-12 items-center gap-2 border-b border-kumo-hairline bg-canvas px-3 sm:px-4 md:px-6">
        <Logo href="/" className="mr-2 shrink-0" />
        <span className="text-[15px] font-semibold text-foreground">服务状态</span>
        <span className="ml-auto text-xs text-muted-foreground">
          更新于 {formatDate(data.generatedAt, tz)}
        </span>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-[1120px] flex-1 px-3 py-5 sm:px-4 sm:py-6 md:px-8 md:py-7">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-lg font-semibold leading-7 text-foreground sm:text-xl">
              服务状态
            </h1>
            <p className="max-w-2xl break-words text-sm leading-6 text-muted-foreground">
              实时监控状态、24 小时 / 30 天可用率与故障记录。
            </p>
          </div>
          <span
            className={
              data.overall === "operational"
                ? "kumo-badge kumo-badge-success"
                : data.overall === "degraded"
                  ? "kumo-badge"
                  : "kumo-badge kumo-badge-neutral"
            }
          >
            {data.overall === "operational"
              ? "全部正常"
              : data.overall === "degraded"
                ? "存在异常"
                : "暂无数据"}
          </span>
        </div>

        {data.monitors.length === 0 ? (
          <div className="kumo-panel flex min-h-[160px] items-center justify-center px-4 py-10 text-sm text-muted-foreground">
            暂无启用的监控
          </div>
        ) : (
          <TablePanel minWidthClass="lg:min-w-[760px]" className="mb-6">
            <TableHeader>
              <TableRow>
                <TableHead>监控</TableHead>
                <TableHead className="hidden sm:table-cell">类型</TableHead>
                <TableHead className="hidden sm:table-cell">状态</TableHead>
                <TableHead className="hidden sm:table-cell">24h 可用率</TableHead>
                <TableHead className="hidden sm:table-cell">30d 可用率</TableHead>
                <TableHead className="hidden sm:table-cell">最近检查</TableHead>
                <TableHead className="hidden sm:table-cell">耗时</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.monitors.map((m) => {
                const meta = STATUS_META[m.status] ?? STATUS_META.unknown
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium text-foreground">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{m.name}</span>
                        <span className={`${meta.cls} sm:hidden`}>{meta.label}</span>
                        {m.openIncident ? (
                          <span className="kumo-badge">故障中</span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                        <span>{TYPE_LABELS[m.type] ?? m.type}</span>
                        <span>24h {fmtPercent(m.uptime24h)}</span>
                        <span>30d {fmtPercent(m.uptime30d)}</span>
                        <span>{m.lastCheckAt ? formatDate(m.lastCheckAt, tz) : "未检查"}</span>
                        <span>
                          {m.lastLatencyMs !== null && m.lastLatencyMs !== undefined
                            ? `${m.lastLatencyMs} ms`
                            : "—"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {TYPE_LABELS[m.type] ?? m.type}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span className={meta.cls}>{meta.label}</span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{fmtPercent(m.uptime24h)}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{fmtPercent(m.uptime30d)}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {m.lastCheckAt ? formatDate(m.lastCheckAt, tz) : "—"}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {m.lastLatencyMs !== null && m.lastLatencyMs !== undefined
                        ? `${m.lastLatencyMs} ms`
                        : "—"}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </TablePanel>
        )}

        <h2 className="mb-3 text-base font-semibold text-foreground">故障记录（30 天内）</h2>
        {data.incidents.length === 0 ? (
          <div className="kumo-panel flex min-h-[120px] items-center justify-center px-4 py-8 text-sm text-muted-foreground">
            近 30 天无故障记录
          </div>
        ) : (
          <TablePanel minWidthClass="lg:min-w-[680px]">
            <TableHeader>
              <TableRow>
                <TableHead>监控</TableHead>
                <TableHead className="hidden sm:table-cell">开始时间</TableHead>
                <TableHead className="hidden sm:table-cell">结束时间</TableHead>
                <TableHead className="hidden sm:table-cell">状态</TableHead>
                <TableHead className="hidden sm:table-cell">持续</TableHead>
                <TableHead className="hidden sm:table-cell">摘要</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.incidents.map((inc) => (
                <TableRow key={inc.id}>
                  <TableCell className="font-medium text-foreground">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{inc.monitorName}</span>
                      {inc.status === "open" ? (
                        <span className="kumo-badge sm:hidden">进行中</span>
                      ) : (
                        <span className="kumo-badge kumo-badge-success sm:hidden">已恢复</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground sm:hidden">
                      <span>{formatDate(inc.startedAt, tz)}</span>
                      <span>{inc.endedAt ? formatDate(inc.endedAt, tz) : "—"}</span>
                      <span>{fmtDuration(inc.durationSeconds)}</span>
                      <span className="truncate">{inc.summary ?? "—"}</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(inc.startedAt, tz)}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {inc.endedAt ? formatDate(inc.endedAt, tz) : "—"}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {inc.status === "open" ? (
                      <span className="kumo-badge">进行中</span>
                    ) : (
                      <span className="kumo-badge kumo-badge-success">已恢复</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {fmtDuration(inc.durationSeconds)}
                  </TableCell>
                  <TableCell className="hidden max-w-[320px] truncate text-muted-foreground sm:table-cell">
                    {inc.summary ?? "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TablePanel>
        )}

        <p className="mt-6 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground">返回首页</Link>
        </p>
      </main>
    </div>
  )
}
