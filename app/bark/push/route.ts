import { getDb } from "@/lib/db"
import {
  barkErrorResponse,
  barkResultResponse,
  buildBarkPayload,
  pushBarkPayload,
} from "@/lib/bark-compat"

export async function POST(request: Request) {
  let fields: Record<string, any>
  try {
    fields = (await request.json()) as Record<string, any>
  } catch {
    return barkErrorResponse(400, "请求体不是合法 JSON")
  }
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    return barkErrorResponse(400, "请求体必须是 JSON 对象")
  }
  const deviceKey = typeof fields.device_key === "string" ? fields.device_key.trim() : ""
  if (!deviceKey) {
    return barkErrorResponse(400, "device_key 不能为空")
  }
  const built = buildBarkPayload({ params: fields })
  if (!built.ok) {
    return barkErrorResponse(400, built.message)
  }
  const result = await pushBarkPayload(getDb(), deviceKey, built.payload, request)
  return barkResultResponse(result)
}
