"use client"

import { useEffect, useState } from "react"
import { UseFormReturn } from "react-hook-form"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form"
import { InfoHint } from "@/components/shell/info-hint"
import {
  CHANNEL_EVENT_LABELS,
  CHANNEL_EVENT_TYPES,
  type ChannelEventType,
} from "@/lib/channels/events"
import type { ChannelFormData } from "@/lib/db/schema/channels"

export function parseSubscribedForForm(raw: string | null | undefined): ChannelEventType[] {
  if (!raw) return [...CHANNEL_EVENT_TYPES]
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is ChannelEventType =>
        (CHANNEL_EVENT_TYPES as readonly string[]).includes(x),
      )
    }
  } catch {}
  return [...CHANNEL_EVENT_TYPES]
}

export function EventSubscriptionFields({ form }: { form: UseFormReturn<ChannelFormData> }) {
  const subscribedRaw = form.watch("subscribedEvents")
  const silentEnabled = form.watch("silentEnabled")
  const [selected, setSelected] = useState<ChannelEventType[]>(() =>
    parseSubscribedForForm(subscribedRaw),
  )

  useEffect(() => {
    setSelected(parseSubscribedForForm(subscribedRaw))
  }, [subscribedRaw])

  function toggle(event: ChannelEventType, checked: boolean) {
    const next = checked
      ? [...selected, event]
      : selected.filter((x) => x !== event)
    const all = next.length === CHANNEL_EVENT_TYPES.length
    setSelected(next)
    form.setValue("subscribedEvents", all || next.length === 0 ? "" : JSON.stringify(next), {
      shouldDirty: true,
    })
  }

  return (
    <>
      <div className="grid gap-1.5">
        <div className="flex items-center gap-1.5">
          <Label>事件订阅</Label>
          <InfoHint>
            <p>只向该通道推送勾选的事件，通道测试不受限制</p>
            <p>全部勾选与不勾选等效，都视为全订阅</p>
          </InfoHint>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CHANNEL_EVENT_TYPES.map((event) => (
            <label
              key={event}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-kumo-hairline px-3 py-2"
            >
              <Checkbox
                checked={selected.includes(event)}
                onCheckedChange={(checked) => toggle(event, checked === true)}
              />
              <span className="min-w-0 truncate text-sm">{CHANNEL_EVENT_LABELS[event]}</span>
            </label>
          ))}
        </div>
      </div>
      <FormField
        control={form.control}
        name="silentEnabled"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center gap-2">
              <FormControl>
                <Switch checked={field.value ?? false} onCheckedChange={field.onChange} />
              </FormControl>
              <FormLabel className="mt-0">静默时段</FormLabel>
              <InfoHint>
                <p>静默期间消息暂存，时段结束后合并一条补发（按设置时区，可跨午夜）</p>
                <p>静默会延迟告警，重要告警请谨慎开启</p>
              </InfoHint>
            </div>
            <FormMessage />
          </FormItem>
        )}
      />
      {silentEnabled ? (
        <div className="grid grid-cols-2 gap-3">
          <FormField
            control={form.control}
            name="silentStart"
            render={({ field }) => (
              <FormItem>
                <FormLabel>开始</FormLabel>
                <FormControl>
                  <Input type="time" className="h-9" {...field} value={field.value ?? ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="silentEnd"
            render={({ field }) => (
              <FormItem>
                <FormLabel>结束</FormLabel>
                <FormControl>
                  <Input type="time" className="h-9" {...field} value={field.value ?? ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      ) : null}
    </>
  )
}
