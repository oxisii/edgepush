"use client"

import { InfoHint } from "@/components/shell/info-hint"
import { Label } from "@/components/ui/label"

export function SettingsSection({
  title,
  hint,
  children,
}: {
  title: string
  hint?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="kumo-panel p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint ? <InfoHint>{hint}</InfoHint> : null}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export function SettingsRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: React.ReactNode
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex items-center gap-1.5 sm:w-44 sm:shrink-0">
        <Label htmlFor={htmlFor}>{label}</Label>
        {hint ? <InfoHint>{hint}</InfoHint> : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-1">{children}</div>
    </div>
  )
}
