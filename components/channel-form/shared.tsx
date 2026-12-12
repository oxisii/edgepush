"use client"

import type { ReactNode } from "react"
import type { FieldPath, UseFormReturn } from "react-hook-form"
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge"
import { InfoHint } from "@/components/shell/info-hint"
import type { ChannelFormData } from "@/lib/db/schema/channels"

export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
}

export function LabelWithHint({
  label,
  required,
  hintLabel,
  hint,
}: {
  label: ReactNode
  required?: boolean
  hintLabel?: string
  hint?: ReactNode
}) {
  return (
    <div className="flex items-center gap-1">
      <FormLabel>
        {label}
        {required ? <span className="text-kumo-text-danger ml-1">*</span> : null}
      </FormLabel>
      {hint ? <InfoHint label={hintLabel}>{hint}</InfoHint> : null}
    </div>
  )
}

interface TextFieldProps {
  form: UseFormReturn<ChannelFormData>
  name: FieldPath<ChannelFormData>
  label: ReactNode
  required?: boolean
  hintLabel?: string
  hint?: ReactNode
  placeholder?: string
  type?: string
  mono?: boolean
  autoComplete?: string
  className?: string
  inputClassName?: string
  children?: ReactNode
}

export function TextField({
  form,
  name,
  label,
  required,
  hintLabel,
  hint,
  placeholder,
  type = "text",
  mono,
  autoComplete,
  className,
  inputClassName,
  children,
}: TextFieldProps) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <LabelWithHint label={label} required={required} hintLabel={hintLabel} hint={hint} />
          <div className="flex gap-2">
            <FormControl>
              <Input
                type={type}
                autoComplete={autoComplete}
                placeholder={placeholder}
                className={[mono ? "font-mono" : "", inputClassName].filter(Boolean).join(" ")}
                {...field}
                value={(field.value ?? "") as string}
              />
            </FormControl>
            {children}
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

export function FormSection({
  title,
  hintLabel,
  hint,
  children,
  collapsible = false,
}: {
  title: ReactNode
  hintLabel?: string
  hint?: ReactNode
  children: ReactNode
  collapsible?: boolean
}) {
  const heading = (
    <>
      <span>{title}</span>
      {hint ? <InfoHint label={hintLabel}>{hint}</InfoHint> : null}
    </>
  )
  if (!collapsible) {
    return (
      <div className="grid gap-3">
        <div className="flex items-center gap-1 kumo-title-group">{heading}</div>
        {children}
      </div>
    )
  }
  return (
    <details className="rounded-md border border-kumo-hairline px-3 py-2.5">
      <summary className="flex cursor-pointer list-none items-center gap-1 kumo-title-group [&::-webkit-details-marker]:hidden">
        {heading}
      </summary>
      <div className="mt-3 grid gap-3">{children}</div>
    </details>
  )
}

export function StatusRow({
  tone,
  label,
  detail,
}: {
  tone: StatusTone
  label: string
  detail?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">连接状态</span>
      <StatusBadge tone={tone}>{label}</StatusBadge>
      {detail ? <span className="text-muted-foreground">{detail}</span> : null}
    </div>
  )
}

export function ActionsRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>
}
