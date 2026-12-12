"use client"

import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"
import { FieldGrid, TextField } from "./shared"

interface WecomAppFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function WecomAppFields({ form }: WecomAppFieldsProps) {
  return (
    <>
      <FieldGrid>
        <TextField form={form} name="corpId" label="企业 ID" required placeholder="ww..." />
        <TextField form={form} name="agentId" label="应用 ID" required placeholder="数字 ID" />
      </FieldGrid>
      <TextField
        form={form}
        name="secret"
        label="应用密钥"
        required
        type="password"
        placeholder="应用 Secret"
      />
    </>
  )
}
