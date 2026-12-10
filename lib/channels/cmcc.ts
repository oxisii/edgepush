import { BaseChannel, ChannelConfig, SendMessageOptions } from "./base"
import {
  isCmccKeyConfigured,
  pushCmccMedia,
  pushCmccText,
  type CmccGatewayResult,
} from "@/lib/cmcc/gateway"

interface CmccMessage {
  msgtype?: "text" | "media"
  title?: string
  text?: string
  content?: string
  mediaType?: string
  mediaUrl?: string
  thumbnailUrl?: string
  mediaFileName?: string
  mediaSize?: number
  mediaMimeType?: string
}

const CMCC_KEY_MISSING = "尚未填写本通道的 CMCC_API_KEY，请在通道表单中填写并保存后再推送"
const CMCC_CHANNEL_MISSING = "缺少通道 ID，无法定位本通道的 CMCC 网关"

function throwGatewayError(result: CmccGatewayResult): never {
  const message = result.message || "CMCC 推送失败"
  if (message.includes("CMCC_API_KEY")) {
    throw new Error(CMCC_KEY_MISSING)
  }
  throw new Error(`CMCC 推送失败: ${message}`)
}

export class CmccChannel extends BaseChannel {
  readonly config: ChannelConfig = {
    type: "cmcc",
    label: "中国移动新消息",
    templates: [
      {
        type: "text",
        name: "文本消息",
        description: "通过中国移动新消息 ClawBot 发送纯文本通知，单条最多 4000 字",
        fields: [
          {
            key: "title",
            description: "消息标题（可选，与正文合并发送）",
            required: false,
            component: "input",
          },
          {
            key: "text",
            description: "消息内容",
            required: true,
            component: "textarea",
          },
          {
            key: "msgtype",
            component: "hidden",
            defaultValue: "text",
          },
        ],
      },
      {
        type: "media",
        name: "媒体消息",
        description: "通过中国移动新消息 ClawBot 发送图片、音频、视频或文件（使用公开可访问的媒体 URL）",
        fields: [
          {
            key: "mediaType",
            description: "媒体类型",
            required: true,
            component: "select",
            options: [
              { value: "IMAGE", label: "图片" },
              { value: "VIDEO", label: "视频" },
              { value: "AUDIO", label: "音频" },
              { value: "FILE", label: "文件" },
              { value: "TEXT", label: "文本" },
            ],
          },
          {
            key: "mediaUrl",
            description: "媒体文件 URL",
            required: true,
            component: "input",
            placeholder: "https://example.com/example.png",
          },
          {
            key: "content",
            description: "文字说明（可选）",
            required: false,
            component: "textarea",
          },
          {
            key: "mediaFileName",
            description: "文件名（可选）",
            required: false,
            component: "input",
          },
          {
            key: "mediaMimeType",
            description: "MIME 类型（可选）",
            required: false,
            component: "input",
            placeholder: "image/png",
          },
          {
            key: "msgtype",
            component: "hidden",
            defaultValue: "media",
          },
        ],
      },
    ],
  }

  async sendMessage(message: CmccMessage, options: SendMessageOptions): Promise<Response> {
    const apiKey = String(options.secret || "").trim()
    const channelId = String(options.channelId || "").trim()
    if (!isCmccKeyConfigured(apiKey)) {
      throw new Error(CMCC_KEY_MISSING)
    }
    if (!channelId) {
      throw new Error(CMCC_CHANNEL_MISSING)
    }

    const recipient = String(options.chatId || "").trim()

    let result: CmccGatewayResult
    if (message.msgtype === "media") {
      const mediaUrl = String(message.mediaUrl || "").trim()
      if (!mediaUrl) {
        throw new Error("媒体消息必须提供 mediaUrl")
      }
      result = await pushCmccMedia(
        {
          to: recipient || undefined,
          mediaType: String(message.mediaType || "FILE"),
          content: message.content ? String(message.content) : undefined,
          mediaUrl,
          thumbnailUrl: message.thumbnailUrl ? String(message.thumbnailUrl) : undefined,
          mediaFileName: message.mediaFileName ? String(message.mediaFileName) : undefined,
          mediaSize: typeof message.mediaSize === "number" ? message.mediaSize : undefined,
          mediaMimeType: message.mediaMimeType ? String(message.mediaMimeType) : undefined,
        },
        channelId,
        apiKey,
      )
    } else {
      const text = String(message.text ?? message.content ?? "").trim()
      if (!text) {
        throw new Error("消息内容不能为空")
      }
      if (text.length > 4000) {
        throw new Error("消息内容不能超过 4000 个字符")
      }
      result = await pushCmccText(
        {
          to: recipient || undefined,
          title: message.title ? String(message.title) : undefined,
          body: text,
        },
        channelId,
        apiKey,
      )
    }

    if (!result.ok) {
      throwGatewayError(result)
    }

    return new Response(
      JSON.stringify({
        message: "推送成功",
        messageId: result.data?.messageId,
        status: result.data?.status,
        to: result.data?.to,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    )
  }
}
