import { NextRequest } from "next/server"
import { handleOpushPush } from "@/lib/opush"

/**
 * Opush 兼容短地址：GET /:key/:title/:body
 * key 即 endpointId，title/body 为路径段，查询参数同样并入推送内容。
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string; title: string; body: string }> },
) {
  const { key, title, body } = await params
  return handleOpushPush(request, key, "[OPUSH_SHORT]", {
    title: decodeURIComponent(title),
    body: decodeURIComponent(body),
  })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ key: string; title: string; body: string }> },
) {
  const { key, title, body } = await params
  return handleOpushPush(request, key, "[OPUSH_SHORT]", {
    title: decodeURIComponent(title),
    body: decodeURIComponent(body),
  })
}
