"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { FormSection, TextField } from "./shared"

interface FeishuFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function FeishuFields({ form }: FeishuFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
    />
  )
}

export function FeishuAdvancedFields({ form }: FeishuFieldsProps) {
  return (
    <FormSection title="高级" collapsible>
      <TextField form={form} name="secret" label="签名密钥" placeholder="可选" />
    </FormSection>
  )
}
