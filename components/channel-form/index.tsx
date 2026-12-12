import { DingtalkFields } from "./dingtalk-fields"
import { WecomAppFields } from "./wecom-app-fields"
import { TelegramFields } from "./telegram-fields"
import { WecomFields } from "./wecom-fields"
import { FeishuFields } from "./feishu-fields"
import { DiscordFields } from "./discord-fields"
import { BarkFields } from "./bark-fields"
import { WebhookFields } from "./webhook-fields"
import { WeixinFields } from "./weixin-fields"
import { CmccFields } from "./cmcc-fields"
import { QqFields } from "./qq-fields"
import { CHANNEL_TYPES } from "@/lib/channels"
import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"

interface ChannelFormFieldsProps {
    type: string
    form: UseFormReturn<ChannelFormData>
    channelId?: string
}

export function ChannelFormFields({ type, form, channelId }: ChannelFormFieldsProps) {
    // 根据渠道类型渲染不同的表单字段
    switch (type) {
        case CHANNEL_TYPES.DINGTALK:
            return <DingtalkFields form={form} />

        case CHANNEL_TYPES.WECOM:
            return <WecomFields form={form} />

        case CHANNEL_TYPES.WECOM_APP:
            return <WecomAppFields form={form} />

        case CHANNEL_TYPES.TELEGRAM:
            return <TelegramFields form={form} channelId={channelId} />
            
        case CHANNEL_TYPES.FEISHU:
            return <FeishuFields form={form} />
            
        case CHANNEL_TYPES.DISCORD:
            return <DiscordFields form={form} />
            
        case CHANNEL_TYPES.BARK:
            return <BarkFields form={form} />
            
        case CHANNEL_TYPES.WEBHOOK:
            return <WebhookFields form={form} />

        case CHANNEL_TYPES.WEIXIN:
            return <WeixinFields form={form} channelId={channelId} />

        case CHANNEL_TYPES.CMCC:
            return <CmccFields form={form} channelId={channelId} />

        case CHANNEL_TYPES.QQ:
            return <QqFields form={form} channelId={channelId} />

        default:
            return null
    }
} 
