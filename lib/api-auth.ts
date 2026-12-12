import { auth } from "@/lib/auth"
import { NextResponse } from "next/server"
import { z } from "zod"

/** 管理类 API 统一鉴权：返回当前用户 id，未登录返回 401 响应 */
export async function requireUser(): Promise<string | NextResponse> {
  const session = await auth()
  const userId = session?.user?.id ?? null
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  return userId
}

/** 通道类 API 统一鉴权：返回当前用户 id，未登录返回 401 响应 */
export async function requireChannelUser(): Promise<string | NextResponse> {
  const session = await auth()
  const userId = session?.user?.id ?? null
  if (!userId) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  return userId
}

export function zodErrorResponse(error: z.ZodError): NextResponse {
  return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
}
