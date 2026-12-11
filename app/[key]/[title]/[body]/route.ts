import { NextRequest, NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { pushToEndpointId } from "@/lib/push"
import { buildOpushPayload, readPostPayload } from "@/lib/opush"

/**
 * Opush 兼容短地址：GET /:key/:title/:body
 * key 即 endpointId，title/body 为路径段，查询参数同样并入推送内容。
 */
async function handle(request: NextRequest, key: string, title: string, body: string) {
  try {
    const db = getDb()
    const params = request.nextUrl.searchParams
    let extra: Record<string, any> | undefined
    if (request.method === "POST" || request.method === "PUT") {
      extra = await readPostPayload(request)
    }
    params.set("title", title)
    params.set("body", body)
    const payload = buildOpushPayload(params, extra)
    const result = await pushToEndpointId(db, key, payload, null, {
      type: "endpoint",
      ip: request.headers.get("cf-connecting-ip"),
      userAgent: request.headers.get("user-agent"),
    })
    return NextResponse.json(
      { code: result.ok ? 0 : result.status, message: result.message },
      { status: result.ok ? 200 : result.status },
    )
  } catch (error) {
    console.error("[OPUSH_SHORT]", error)
    return NextResponse.json(
      { code: 500, message: error instanceof Error ? error.message : "推送失败" },
      { status: 500 },
    )
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string; title: string; body: string }> },
) {
  const { key, title, body } = await params
  return handle(request, key, decodeURIComponent(title), decodeURIComponent(body))
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ key: string; title: string; body: string }> },
) {
  const { key, title, body } = await params
  return handle(request, key, decodeURIComponent(title), decodeURIComponent(body))
}
