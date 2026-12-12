import { getValidSession } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { endpoints, endpointChannels } from "@/lib/db/schema/endpoints"
import { and, eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { allChannelsOwnedByUser } from "@/lib/target-ownership"


export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ endpointId: string }> }
) {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const json = await req.json() as Record<string, any>
    const { endpointId } = await params

    const endpoint = await db.query.endpoints.findFirst({
      where: and(
        eq(endpoints.id, endpointId),
        eq(endpoints.userId, session.user.id!)
      ),
    })

    if (!endpoint) {
      return new NextResponse("Not found", { status: 404 })
    }

    const { channelIds, channelId, ...rest } = json ?? ({ } as Record<string, any>)

    const updates: Record<string, unknown> = {}
    if (rest.name !== undefined) updates.name = rest.name
    if (rest.rule !== undefined) updates.rule = rest.rule
    if (rest.status !== undefined) updates.status = rest.status

    let newChannelIds: string[] | undefined
    if (Array.isArray(channelIds)) {
      newChannelIds = [...new Set(channelIds.filter(Boolean))]
      if (newChannelIds.length === 0) {
        return new NextResponse("请选择推送通知渠道", { status: 400 })
      }
    } else if (typeof channelId === "string" && channelId) {
      newChannelIds = [channelId]
    }
    if (newChannelIds) {
      if (!(await allChannelsOwnedByUser(db, session.user.id!, newChannelIds))) {
        return new NextResponse("所选渠道不存在或不属于当前用户", { status: 400 })
      }
      updates.channelId = newChannelIds[0]
    }

    const updated = await db.update(endpoints)
      .set(updates as any)
      .where(eq(endpoints.id, endpointId))
      .returning()

    if (newChannelIds) {
      await db.delete(endpointChannels)
        .where(eq(endpointChannels.endpointId, endpointId))
      await db.insert(endpointChannels).values(
        newChannelIds.map((cid) => ({
          endpointId,
          channelId: cid,
        })),
      )
    }

    return NextResponse.json(updated[0])
  } catch (error) {
    console.error("[ENDPOINT_PATCH]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ endpointId: string }> }
) {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const { endpointId } = await params

    const endpoint = await db.query.endpoints.findFirst({
      where: and(
        eq(endpoints.id, endpointId),
        eq(endpoints.userId, session.user.id!)
      ),
    })

    if (!endpoint) {
      return new NextResponse("Not found", { status: 404 })
    }

    await db.delete(endpointChannels)
      .where(eq(endpointChannels.endpointId, endpointId))
    await db.delete(endpoints).where(eq(endpoints.id, endpointId))

    return new NextResponse(null, { status: 204 })
  } catch (error) {
    console.error("[ENDPOINT_DELETE]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
}
