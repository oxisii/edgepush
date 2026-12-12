import { getValidSession } from "@/lib/auth-guard"
import { NextResponse } from "next/server"
import { z } from "zod"
import { getDb } from "@/lib/db"
import { isOwnerUser } from "@/lib/owner"

export async function requireUser(): Promise<string | NextResponse> {
  const session = await getValidSession()
  const userId = session?.user?.id ?? null
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  return userId
}

export async function requireOwner(): Promise<string | NextResponse> {
  const userId = await requireUser()
  if (userId instanceof NextResponse) return userId
  if (!(await isOwnerUser(getDb(), userId))) {
    return NextResponse.json({ error: "仅实例所有者可操作" }, { status: 403 })
  }
  return userId
}

export async function requireChannelUser(): Promise<string | NextResponse> {
  const session = await getValidSession()
  const userId = session?.user?.id ?? null
  if (!userId) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  return userId
}

export function zodErrorResponse(error: z.ZodError): NextResponse {
  return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
}
