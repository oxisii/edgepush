"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { TextField } from "./shared"

interface BarkFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function BarkFields({ form }: BarkFieldsProps) {
  return (
    <TextField
      form={form}
      name="webhook"
      label="Webhook"
      required
      mono
      placeholder="https://api.day.app/YOUR_DEVICE_KEY/"
    />
  )
}
