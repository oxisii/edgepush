"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { FormSection, TextField } from "./shared"

interface DingtalkFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function DingtalkFields({ form }: DingtalkFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      mono
      placeholder="https://oapi.dingtalk.com/robot/send?access_token=..."
    />
  )
}

export function DingtalkAdvancedFields({ form }: DingtalkFieldsProps) {
  return (
    <FormSection title="高级" collapsible>
      <TextField form={form} name="secret" label="签名密钥" placeholder="加签时填写" />
    </FormSection>
  )
}
