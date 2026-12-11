/**
 * RSSHub 目标路由拼接：按目标（Telegram 频道 / X 用户 / YouTube 频道）与输入形态拼出
 * RSSHub 路由路径；拉取时再拼上当前实例地址与密钥。密钥只用于出站请求，
 * 不写进任何返回、日志或存储（rsshub_settings 表除外）。
 */

import type { RssHubTarget } from "@/lib/db/schema/followings"

export const RSSHUB_TARGET_LABELS: Record<RssHubTarget, string> = {
  telegram: "Telegram 频道",
  x: "X 用户",
  youtube: "YouTube 频道",
}

const TELEGRAM_USERNAME_RE = /^[A-Za-z0-9_]{5,32}$/
const X_USERNAME_RE = /^[A-Za-z0-9_]{1,15}$/
const YOUTUBE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/
const YOUTUBE_HANDLE_RE = /^[A-Za-z0-9_.-]{3,30}$/
const YOUTUBE_CUSTOM_SLUG_RE = /^[A-Za-z0-9_.-]{3,30}$/

function fail(message: string): never {
  throw new Error(message)
}

/** Telegram 频道名（去掉 @ 前缀）→ /telegram/channel/:username */
export function parseTelegramChannel(input: string): string {
  const username = input.trim().replace(/^@/, "")
  if (!TELEGRAM_USERNAME_RE.test(username)) {
    fail("请输入有效的 Telegram 频道名（5-32 位字母、数字或下划线，可带 @）")
  }
  return `/telegram/channel/${username}`
}

/** X 用户名（去掉 @ 前缀）→ /twitter/user/:id */
export function parseXUser(input: string): string {
  const username = input.trim().replace(/^@/, "")
  if (!X_USERNAME_RE.test(username)) {
    fail("请输入有效的 X 用户名（1-15 位字母、数字或下划线，可带 @）")
  }
  return `/twitter/user/${username}`
}

/**
 * YouTube 输入按形态选路由：
 * - @handle 或用户名 → /youtube/user/:username
 * - UC 开头的 24 位频道 ID（或 youtube.com/channel/UC... 链接）→ /youtube/channel/:id
 * - 自定义网址（youtube.com/c/:slug）→ /youtube/c/:slug
 * 选不出来时报错明示。
 */
export function parseYouTubeInput(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) fail("请输入 YouTube 频道的 @handle、用户名、频道 ID 或频道链接")

  // 链接形态
  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL
    try {
      url = new URL(trimmed)
    } catch {
      fail("请输入有效的 YouTube 链接")
    }
    const host = url.hostname.replace(/^www\./, "")
    if (host !== "youtube.com" && host !== "m.youtube.com" && host !== "youtu.be") {
      fail("请输入 youtube.com 的频道链接")
    }
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent)
    if (parts[0]?.startsWith("@")) {
      const handle = parts[0].slice(1)
      if (!YOUTUBE_HANDLE_RE.test(handle)) fail("链接里的 @handle 无效")
      return `/youtube/user/${handle}`
    }
    if (parts[0] === "channel" && parts[1]) {
      if (!YOUTUBE_CHANNEL_ID_RE.test(parts[1])) fail("链接里的频道 ID 无效（应为 UC 开头的 24 位）")
      return `/youtube/channel/${parts[1]}`
    }
    if (parts[0] === "c" && parts[1]) {
      if (!YOUTUBE_CUSTOM_SLUG_RE.test(parts[1])) fail("链接里的自定义网址无效")
      return `/youtube/c/${parts[1]}`
    }
    if (parts[0] === "user" && parts[1]) {
      if (!YOUTUBE_HANDLE_RE.test(parts[1])) fail("链接里的用户名无效")
      return `/youtube/user/${parts[1]}`
    }
    if (parts[0] === "feeds" && parts[1] === "videos.xml") {
      const channelId = url.searchParams.get("channel_id") ?? ""
      if (!YOUTUBE_CHANNEL_ID_RE.test(channelId)) fail("链接里的 channel_id 无效（应为 UC 开头的 24 位）")
      return `/youtube/channel/${channelId}`
    }
    fail("识别不出这是 YouTube 频道链接（支持 /@handle、/channel/UC...、/c/自定义网址、/user/用户名）")
  }

  // 裸输入形态
  if (trimmed.startsWith("@")) {
    const handle = trimmed.slice(1)
    if (!YOUTUBE_HANDLE_RE.test(handle)) fail("请输入有效的 @handle（3-30 位字母、数字、点、下划线或中划线）")
    return `/youtube/user/${handle}`
  }
  if (YOUTUBE_CHANNEL_ID_RE.test(trimmed)) {
    return `/youtube/channel/${trimmed}`
  }
  if (/^UC[A-Za-z0-9_-]+$/.test(trimmed)) {
    fail("频道 ID 应为 UC 开头的 24 位字符，或改用 @handle / 用户名 / 频道链接")
  }
  if (YOUTUBE_HANDLE_RE.test(trimmed)) {
    return `/youtube/user/${trimmed}`
  }
  fail("请输入 YouTube 的 @handle、用户名、UC 开头的 24 位频道 ID 或频道链接")
}

/** 按目标把用户输入拼成 RSSHub 路由路径；输入无效时抛出带明示的错误 */
export function rsshubRoute(target: RssHubTarget, input: string): string {
  switch (target) {
    case "telegram":
      return parseTelegramChannel(input)
    case "x":
      return parseXUser(input)
    case "youtube":
      return parseYouTubeInput(input)
  }
}

/** 规范化实例地址：允许不带协议（默认 https），必须是 http/https 的有效 URL，去掉末尾斜杠 */
export function normalizeRsshubBaseUrl(input: string): string {
  let trimmed = input.trim()
  if (!trimmed) fail("请填写 RSSHub 实例地址")
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    fail("RSSHub 实例地址仅支持 http/https")
  }
  if (!/^https?:\/\//i.test(trimmed)) trimmed = `https://${trimmed}`
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    fail("RSSHub 实例地址无效（如 https://rsshub.example.com）")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail("RSSHub 实例地址仅支持 http/https")
  }
  if (!url.hostname) fail("RSSHub 实例地址无效（如 https://rsshub.example.com）")
  return url.toString().replace(/\/+$/, "")
}

/**
 * 拼完整拉取地址：<base><路由>，配了密钥则追加 ?key=（已有查询参数时用 &key=）。
 * base 统一走 normalizeRsshubBaseUrl 归一化（去首尾空格、去尾部斜杠、补协议头），
 * 保证 base 与路由之间只有一个斜杠。拉取与健康检查都走这条路径。
 * 密钥只出现在出站请求里，调用方不得把返回值写进日志或接口返回。
 */
export function buildRsshubUrl(baseUrl: string, route: string, accessKey?: string | null): string {
  const base = normalizeRsshubBaseUrl(baseUrl)
  const path = route.startsWith("/") ? route : `/${route}`
  let url = `${base}${path}`
  if (accessKey) {
    url += `${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(accessKey)}`
  }
  return url
}

export interface RsshubTestResult {
  ok: boolean
  /** HTTP 状态码（连不上时为 null） */
  status: number | null
  message: string
}

const HEALTHZ_TIMEOUT_MS = 10_000

/** 测试连接：GET <base>/healthz（带密钥）。返回信息不含密钥与带密钥的完整地址 */
export async function testRsshubInstance(baseUrl: string, accessKey?: string | null): Promise<RsshubTestResult> {
  const base = normalizeRsshubBaseUrl(baseUrl)
  const healthz = buildRsshubUrl(base, "/healthz", accessKey)
  let response: Response
  try {
    response = await fetch(healthz, {
      headers: { "user-agent": "OnPush-Following/1.0 (+https://push.outtw.com)" },
      signal: AbortSignal.timeout(HEALTHZ_TIMEOUT_MS),
    })
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "连接超时" : "无法连接到该实例"
    return { ok: false, status: null, message: `${reason}（${base}/healthz）` }
  }
  if (response.ok) {
    return { ok: true, status: response.status, message: "连接成功" }
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, status: response.status, message: `实例返回 ${response.status}：密钥无效或该路由需要密钥` }
  }
  return { ok: false, status: response.status, message: `实例返回 HTTP ${response.status}` }
}
