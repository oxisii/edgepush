import { auth } from "@/lib/auth"

/** 管理类 API 统一鉴权：返回当前用户 id，未登录返回 null */
export async function requireUserId(): Promise<string | null> {
  const session = await auth()
  return session?.user?.id ?? null
}
