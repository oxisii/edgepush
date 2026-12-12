import { BaseChannel, ChannelConfig, SendMessageOptions } from "./base"
import { isQqConfigured, pushQqText, type QqGatewayResult } from "@/lib/qq/gateway"
import { QQ_MAX_TEXT_LENGTH, splitText } from "@/lib/qq/api"
import {
  MESSAGE_EMPTY,
  createGatewayErrorThrower,
  extractTrimmedText,
  mergeTitleText,
  pushSuccessResponse,
} from "./shared"

interface QqMessage {
  msgtype?: "text"
  title?: string
  text?: string
  content?: string
}

const QQ_CREDENTIALS_MISSING = "尚未填写本通道的 QQ 机器人 AppID/AppSecret，请在通道表单中填写并保存后再推送"
const QQ_CHANNEL_MISSING = "缺少通道 ID，无法定位本通道的 QQ 网关"

const throwGatewayError = createGatewayErrorThrower<QqGatewayResult>({
  fallbackMessage: "QQ 推送失败",
  sensitiveMatch: "AppID/AppSecret",
  sensitiveMessage: QQ_CREDENTIALS_MISSING,
})

export class QqChannel extends BaseChannel {
  readonly config: ChannelConfig = {
    type: "qq",
    label: "QQ 机器人",
    templates: [
      {
        type: "text",
        name: "文本消息",
        description: "通过 QQ 官方机器人私聊发送纯文本通知，单条最多 4000 字，超长自动拆条",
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
    ],
  }

  async sendMessage(message: QqMessage, options: SendMessageOptions): Promise<Response> {
    const appId = String(options.botToken || "").trim()
    const appSecret = String(options.secret || "").trim()
    const channelId = String(options.channelId || "").trim()
    if (!isQqConfigured(appId, appSecret)) {
      throw new Error(QQ_CREDENTIALS_MISSING)
    }
    if (!channelId) {
      throw new Error(QQ_CHANNEL_MISSING)
    }

    const recipient = String(options.chatId || "").trim()
    const text = extractTrimmedText(message)
    const title = String(message.title ?? "").trim()
    if (!text && !title) {
      throw new Error(MESSAGE_EMPTY)
    }
    const content = mergeTitleText(title, text)

    const credentials = { appId, appSecret }
    const chunks = splitText(content, QQ_MAX_TEXT_LENGTH)
    let lastMessageId: string | undefined
    for (const chunk of chunks) {
      const result = await pushQqText(
        { to: recipient || undefined, title: undefined, body: chunk },
        channelId,
        credentials,
      )
      if (!result.ok) {
        throwGatewayError(result)
      }
      lastMessageId = result.data?.messageId
    }

    return pushSuccessResponse({
      messageId: lastMessageId,
      chunks: chunks.length,
      to: recipient || undefined,
    })
  }
}
