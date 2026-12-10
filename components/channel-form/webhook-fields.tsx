import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { UseFormReturn } from "react-hook-form"
import type { ChannelFormData } from "@/lib/db/schema/channels"

interface WebhookFieldsProps {
  form: UseFormReturn<ChannelFormData>
}

export function WebhookFields({ form }: WebhookFieldsProps) {
  return (
    <>
      <FormField
        control={form.control}
        name="webhook"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Webhook 地址
              <span className="text-kumo-text-danger ml-1">*</span>
            </FormLabel>
            <FormControl>
              <Input 
                placeholder="https://example.com/api/webhook" 
                className="font-mono"
                {...field} 
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  )
} 