import { NextResponse } from 'next/server'
import { getDb } from '@/lib/db'
import { endpoints } from '@/lib/db/schema/endpoints'
import { endpointGroups } from '@/lib/db/schema/endpoint-groups'
import { eq } from 'drizzle-orm'
import { sendToEndpoint, pushToGroupId, type PushDb } from '@/lib/push'


export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await request.json() as Record<string, any>

  try {
    const db = await getDb()

    const endpoint = await db.query.endpoints.findFirst({
      where: eq(endpoints.id, id),
    })

    if (endpoint) {
      const group = await db.query.endpointGroups.findFirst({
        where: eq(endpointGroups.id, id),
      })

      if (group?.status === 'inactive' || endpoint.status !== 'active') {
        return NextResponse.json(
          { error: '推送接口组已禁用' },
          { status: 403 }
        )
      }

      const result = await sendToEndpoint(db as PushDb, endpoint, body)

      if (result.total === 0) {
        return NextResponse.json(
          { error: '推送接口组不包含任何推送接口' },
          { status: 400 }
        )
      }

      return NextResponse.json({
        status: 'success',
        message: `推送接口组 ${endpoint.name} 处理完成`,
        total: result.total,
        successCount: result.successCount,
        failedCount: result.failedCount,
        details: result.details.map((d) => ({
          endpoint: d.channelName,
          status: d.ok ? 'success' : 'failed',
          error: d.ok ? undefined : d.message,
        })),
      })
    }

    const legacyGroup = await db.query.endpointGroups.findFirst({
      where: eq(endpointGroups.id, id),
    })

    if (!legacyGroup) {
      return NextResponse.json(
        { error: '推送接口组不存在' },
        { status: 404 }
      )
    }

    if (legacyGroup.status === 'inactive') {
      return NextResponse.json(
        { error: '推送接口组已禁用' },
        { status: 403 }
      )
    }

    const result = await pushToGroupId(db as PushDb, id, body)

    if (result.total === 0) {
      return NextResponse.json(
        { error: '推送接口组不包含任何推送接口' },
        { status: 400 }
      )
    }

    return NextResponse.json({
      status: 'success',
      message: `推送接口组 ${legacyGroup.name} 处理完成`,
      total: result.total,
      successCount: result.successCount,
      failedCount: result.failedCount,
      details: result.details.map((d) => ({
        endpoint: d.endpoint,
        status: d.ok ? 'success' : 'failed',
        error: d.ok ? undefined : d.message,
      })),
    })

  } catch (error) {
    console.error('接口组处理错误:', error)
    return NextResponse.json(
      { error: '处理推送接口组请求时出错' },
      { status: 500 }
    )
  }
}
