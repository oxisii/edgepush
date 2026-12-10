"use client"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { Plus, Loader2, Zap, Eye } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { insertEndpointSchema } from "@/lib/db/schema/endpoints"
import { EndpointWithChannels, NewEndpoint } from "@/lib/db/schema/endpoints"
import { useToast } from "@/components/ui/use-toast"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Channel } from "@/lib/channels"
import { CHANNEL_TEMPLATES, CHANNEL_LABELS } from "@/lib/channels"
import { TemplateFields } from "@/components/template-fields"
import { createEndpoint, updateEndpoint, testEndpoint } from "@/lib/services/endpoints"
import { EndpointExample } from "@/components/endpoint-example"

interface EndpointDialogProps {
  mode?: "create" | "edit"
  endpoint?: EndpointWithChannels
  channels: Channel[]
  icon?: React.ReactNode
  onSuccess?: () => void
}

const getInitialTemplateType = (endpoint?: EndpointWithChannels) => {
  if (endpoint) {
    const rule = JSON.parse(endpoint.rule || "{}")
    return rule.msgtype || rule.parse_mode
  }
}

export function EndpointDialog({ 
  mode = "create", 
  endpoint,
  channels,
  icon,
  onSuccess,
}: EndpointDialogProps) {
  const [open, setOpen] = useState(false)
  const [isPending, setIsPending] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [exampleOpen, setExampleOpen] = useState(false)
  const [selectedTemplateType, setSelectedTemplateType] = useState<string | undefined>(
    getInitialTemplateType(endpoint)
  )
  const { toast } = useToast()

  const form = useForm<NewEndpoint>({
    resolver: zodResolver(insertEndpointSchema),
    defaultValues: {
      name: endpoint?.name ?? "",
      channelIds: endpoint?.channels?.map((c) => c.id) ?? [],
      rule: endpoint?.rule ?? "",
      status: endpoint?.status ?? "active",
    },
  })

  const selectedChannelIds = form.watch("channelIds") ?? []
  const firstChannel = selectedChannelIds
    .map((id) => channels.find((c) => c.id === id))
    .find(Boolean)

  const templates = firstChannel ? CHANNEL_TEMPLATES[firstChannel.type] : []
  const template = templates.find(t => t.type === selectedTemplateType)

  async function onSubmit(data: NewEndpoint) {
    try {
      setIsPending(true)
      if (mode === "edit" && endpoint) {
        await updateEndpoint(endpoint.id, data)
        toast({ description: "接口已更新" })
      } else {
        await createEndpoint(data)
        toast({ description: "接口已创建" })
      }
      setOpen(false)
      form.reset()
      onSuccess?.()
    } catch (error) {
      console.error('Endpoint dialog error:', error)
      toast({
        variant: "destructive",
        description: mode === "edit" ? "更新失败，请重试" : "创建失败，请重试" 
      })
    } finally {
      setIsPending(false)
    }
  }

  async function handleTest() {
    if (!endpoint) return
    try {
      setIsTesting(true)
      await testEndpoint(endpoint.id, form.getValues("rule"))
      toast({
        title: "测试成功",
        description: "消息已成功推送",
      })
    } catch (error) {
      toast({
        title: "测试失败",
        description: error instanceof Error ? error.message : "请检查配置是否正确",
        variant: "destructive",
      })
    } finally {
      setIsTesting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {mode === "edit" ? (
          <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
            {icon}
            设置
          </DropdownMenuItem>
        ) : (
          <Button size="sm" className="w-full gap-2 sm:w-auto">
            <Plus className="h-4 w-4" />
            新建
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {mode === "edit" ? "接口设置" : "新建推送接口"}
          </DialogTitle>
          <DialogDescription>
            {mode === "edit" ? "名称、通知渠道、消息模版等配置都在这里" : "添加一个新的推送接口"}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <div className="max-h-[min(60dvh,calc(80vh-160px))] overflow-y-auto overscroll-contain">
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 py-4 px-1">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      名称
                      <span className="text-kumo-text-danger ml-1">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="请输入接口名称" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="channelIds"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      推送通知渠道
                      <span className="text-kumo-text-danger ml-1">*</span>
                    </FormLabel>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {channels.map((channel) => (
                        <label
                          key={channel.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md border border-kumo-hairline px-3 py-2"
                        >
                          <Checkbox
                            checked={field.value?.includes(channel.id) ?? false}
                            onCheckedChange={(checked) => {
                              const next = checked
                                ? [...(field.value ?? []), channel.id]
                                : (field.value ?? []).filter((id) => id !== channel.id)
                              field.onChange(next)
                            }}
                          />
                          <span className="min-w-0 truncate text-sm">{channel.name}</span>
                          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                            {CHANNEL_LABELS[channel.type]}
                          </span>
                        </label>
                      ))}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="rule"
                render={({ field }) => (
                  <FormItem>
                    {firstChannel && (
                      <>
                        <FormLabel>
                          消息模版
                          <span className="text-kumo-text-danger ml-1">*</span>
                        </FormLabel>
                        <Select
                          onValueChange={(value) => {
                            setSelectedTemplateType(value)
                          }}
                          value={selectedTemplateType}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="选择消息类型" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {templates.map((t) => (
                              <SelectItem key={t.type} value={t.type}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {template && (
                          <p className="text-sm text-muted-foreground mb-2">
                            {template.description}
                          </p>
                        )}
                        {template ? (
                          <TemplateFields form={form} template={template} />
                        ) : (
                          <FormControl>
                            <Textarea 
                              placeholder="请先选择消息类型"
                              className="font-mono resize-none h-32"
                              disabled
                              {...field} 
                            />
                          </FormControl>
                        )}
                      </>
                    )}
                    {!firstChannel && (
                      <FormControl>
                        <Textarea 
                          placeholder="请先选择推送通知渠道"
                          className="font-mono resize-none h-32"
                          disabled
                          {...field} 
                        />
                      </FormControl>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
              {mode === "edit" && (
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center gap-2">
                        <FormControl>
                          <Switch
                            checked={field.value === "active"}
                            onCheckedChange={(checked) => field.onChange(checked ? "active" : "inactive")}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">
                          {field.value === "active" ? "启用" : "禁用"}
                        </FormLabel>
                      </div>
                    </FormItem>
                  )}
                />
              )}
              <DialogFooter className="pt-2">
                {mode === "edit" && endpoint && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="gap-2"
                      onClick={() => setExampleOpen(true)}
                    >
                      <Eye className="h-4 w-4" />
                      查看示例
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="gap-2"
                      disabled={isTesting || form.watch("status") !== "active"}
                      onClick={handleTest}
                    >
                      {isTesting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Zap className="h-4 w-4" />
                      )}
                      测试推送
                    </Button>
                  </>
                )}
                <Button variant="outline" onClick={() => setOpen(false)} type="button">
                  取消
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  提交
                </Button>
              </DialogFooter>
            </form>
          </div>
        </Form>
      </DialogContent>
      {mode === "edit" && endpoint && (
        <EndpointExample
          endpoint={endpoint}
          open={exampleOpen}
          onOpenChange={setExampleOpen}
        />
      )}
    </Dialog>
  )
}
