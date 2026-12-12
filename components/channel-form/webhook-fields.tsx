"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { TextField } from "./shared"

interface WebhookFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function WebhookFields({ form }: WebhookFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      mono
      placeholder="https://example.com/api/webhook"
    />
  )
}
