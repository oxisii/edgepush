"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { TextField } from "./shared"

interface WecomFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function WecomFields({ form }: WecomFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      mono
      placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
    />
  )
}
