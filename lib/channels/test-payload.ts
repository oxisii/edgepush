import { CHANNEL_TYPES, type ChannelType } from "./index"
import { DEFAULT_TIMEZONE, formatZoneDateTime } from "@/lib/timezone"

const TEST_LINK = "https://push.outtw.com"
const TEST_TITLE = "OnPush 测试：通知渠道连通性"
const TEST_MEDIA_IMAGE_URL = "https://push.outtw.com/onpush-logo.png"

function formatTestTime(timeZone: string): string {
  return formatZoneDateTime(new Date(), timeZone)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

export function formatChannelTestText(channelName: string, timeZone = DEFAULT_TIMEZONE): string {
  const time = formatTestTime(timeZone)
  return `${TEST_TITLE}\n通道：${channelName}\n时间：${time}`
}

function formatTestMarkdown(channelName: string, timeZone: string): string {
  const time = formatTestTime(timeZone)
  return [
    `### ${TEST_TITLE}`,
    `**通道**：${channelName}`,
    `**时间**：${time}`,
    `[打开 OnPush 控制台](${TEST_LINK})`,
  ].join("\n\n")
}

function formatTestHtml(channelName: string, timeZone: string): string {
  const time = formatTestTime(timeZone)
  return [
    `<b>${TEST_TITLE}</b>`,
    `通道：<b>${escapeHtml(channelName)}</b>`,
    `时间：${time}`,
    `<a href="${TEST_LINK}">打开 OnPush 控制台</a>`,
  ].join("\n")
}

function formatTestFeishuPost(channelName: string, timeZone: string) {
  const time = formatTestTime(timeZone)
  return {
    msg_type: "post",
    content: {
      post: {
        zh_cn: {
          title: TEST_TITLE,
          content: [
            [{ tag: "text", text: `通道：${channelName}`, style: ["bold"] }],
            [{ tag: "text", text: `时间：${time}` }],
            [{ tag: "a", text: "打开 OnPush 控制台", href: TEST_LINK }],
          ],
        },
      },
    },
  }
}

export function buildChannelTestMessage(
  type: ChannelType,
  channelName: string,
  timeZone = DEFAULT_TIMEZONE,
): Record<string, unknown> {
  const text = formatChannelTestText(channelName, timeZone)

  switch (type) {
    case CHANNEL_TYPES.DINGTALK:
      return {
        msgtype: "markdown",
        markdown: { title: TEST_TITLE, text: formatTestMarkdown(channelName, timeZone) },
      }
    case CHANNEL_TYPES.WECOM:
      return {
        msgtype: "markdown",
        markdown: { content: formatTestMarkdown(channelName, timeZone) },
      }
    case CHANNEL_TYPES.WECOM_APP:
      return {
        msgtype: "markdown",
        markdown: { content: formatTestMarkdown(channelName, timeZone) },
        touser: "@all",
      }
    case CHANNEL_TYPES.TELEGRAM:
      return {
        text: formatTestHtml(channelName, timeZone),
        parse_mode: "HTML",
        disable_notification: false,
      }
    case CHANNEL_TYPES.FEISHU:
      return formatTestFeishuPost(channelName, timeZone)
    case CHANNEL_TYPES.DISCORD:
      return { content: text }
    case CHANNEL_TYPES.BARK:
      return { title: "OnPush 测试", body: text }
    case CHANNEL_TYPES.WEBHOOK:
      return {
        method: "POST",
        body: JSON.stringify({
          source: "onpush",
          event: "channel_test",
          text,
        }),
      }
    case CHANNEL_TYPES.WEIXIN:
      return { msgtype: "text", text }
    case CHANNEL_TYPES.CMCC:
      return {
        msgtype: "media",
        mediaType: "IMAGE",
        mediaUrl: TEST_MEDIA_IMAGE_URL,
        content: text,
        mediaFileName: "onpush-logo.png",
        mediaMimeType: "image/png",
      }
    case CHANNEL_TYPES.QQ:
      return { msgtype: "text", title: "OnPush 测试", text }
    default:
      throw new Error(`unsupported_channel_type:${type}`)
  }
}
