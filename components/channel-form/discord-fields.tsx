"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { TextField } from "./shared"

interface DiscordFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function DiscordFields({ form }: DiscordFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      mono
      placeholder="https://discord.com/api/webhooks/..."
    />
  )
}
