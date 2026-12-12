import { z } from "zod"


export type ToolResult = {
  content: Array<{ type: "text"; text: string }>
  isError?: boolean
}

export function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] }
}

export function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true }
}

export function zodFail(error: z.ZodError): ToolResult {
  return fail(error.errors[0]?.message ?? "参数错误")
}
