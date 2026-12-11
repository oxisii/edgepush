import { NextRequest } from "next/server"
import { getDb } from "@/lib/db"
import { pushToEndpointId } from "@/lib/push"


export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const db = await getDb()
    const body = await request.json() as Record<string, any>

    const result = await pushToEndpointId(db, id, body, null, {
      type: "endpoint",
      ip: request.headers.get("cf-connecting-ip"),
      userAgent: request.headers.get("user-agent"),
    })

    if (result.ok) {
      return new Response(JSON.stringify({ message: "推送成功" }), { status: 200 })
    }
    if (result.status === 404) {
      return new Response("推送接口不存在", { status: 404 })
    }
    if (result.status === 403) {
      return new Response("推送接口已禁用", { status: 403 })
    }
    return new Response(
      JSON.stringify({ message: result.message }),
      { status: result.status }
    )

  } catch (error) {
    console.error("Push error:", error)
    return new Response(
      JSON.stringify({ message: error instanceof Error ? error.message : "推送失败" }),
      { status: 500 }
    )
  }
}
