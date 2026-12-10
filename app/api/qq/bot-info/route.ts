import QRCode from "qrcode-svg"
import { auth } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { channels } from "@/lib/db/schema/channels"
import { fetchQqBotInfo, isQqConfigured } from "@/lib/qq/gateway"
import { and, eq } from "drizzle-orm"
import { NextRequest, NextResponse } from "next/server"

// 保存 AppID/AppSecret 后调用：经官方 API 取回机器人名片信息与加好友分享链接，并生成扫码二维码
// 二维码内容只含官方加好友分享链接（robot_appid/robot_uin），不含 AppSecret
export async function GET(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }

    const channelId = String(request.nextUrl.searchParams.get("channelId") || "").trim()
    if (!channelId) {
      return NextResponse.json({ ok: false, error: "channel_id_missing" }, { status: 400 })
    }

    const db = await getDb()
    const channel = await db.query.channels.findFirst({
      where: and(eq(channels.id, channelId), eq(channels.userId, session.user.id)),
    })
    if (!channel) {
      return NextResponse.json({ ok: false, error: "channel_not_found" }, { status: 404 })
    }

    const appId = String(channel.botToken || "").trim()
    const appSecret = String(channel.secret || "").trim()
    if (!isQqConfigured(appId, appSecret)) {
      return NextResponse.json(
        { ok: false, error: "qq_credentials_missing", message: "请先填写并保存本通道的 AppID/AppSecret" },
        { status: 409 },
      )
    }

    const result = await fetchQqBotInfo(channelId, { appId, appSecret })
    if (!result.ok || !result.bot) {
      return NextResponse.json(
        { ok: false, error: "bot_info_failed", message: result.error || "获取机器人信息失败" },
        { status: 502 },
      )
    }

    const qrSvg = new QRCode({
      content: result.bot.shareUrl,
      padding: 4,
      width: 240,
      height: 240,
      color: "#111827",
      background: "#ffffff",
      ecl: "M",
      join: true,
      container: "svg-viewbox",
      xmlDeclaration: false,
    }).svg()
    if (qrSvg.length > 64 * 1024) {
      return NextResponse.json({ ok: false, error: "qr_render_failed" }, { status: 502 })
    }

    return NextResponse.json({ ok: true, bot: result.bot, qrSvg, timestamp: Date.now() })
  } catch (error) {
    console.error("[QQ_BOT_INFO]", error)
    const message = error instanceof Error ? error.message : "bot_info_failed"
    return NextResponse.json({ ok: false, error: "bot_info_failed", message }, { status: 502 })
  }
}
