import { getValidSession } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import {
  endpoints,
  endpointChannels,
  insertEndpointSchema,
} from "@/lib/db/schema/endpoints"
import { listEndpointsForUser } from "@/lib/db/queries"
import { allChannelsOwnedByUser } from "@/lib/target-ownership"
import { generateId } from "@/lib/utils"
import { NextResponse } from "next/server"
import { z } from "zod"


export async function GET() {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const endpointList = await listEndpointsForUser(db, session.user.id!)

    return NextResponse.json(endpointList)
  } catch (error) {
    console.error("[ENDPOINTS_GET]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const json = await req.json() as Record<string, any>
    const rawChannelIds = Array.isArray(json?.channelIds) && json.channelIds.length > 0
      ? [...new Set(json.channelIds as string[])]
      : (json?.channelId ? [json.channelId] : [])

    if (!(await allChannelsOwnedByUser(db, session.user.id!, rawChannelIds))) {
      return new NextResponse("所选渠道不存在或不属于当前用户", { status: 400 })
    }

    const body = insertEndpointSchema.parse({
      ...json,
      channelIds: rawChannelIds,
      id: generateId(),
      userId: session.user.id!,
    })

    const { channelIds, ...endpointValues } = body
    endpointValues.channelId = channelIds![0]

    const endpoint = await db.insert(endpoints).values(endpointValues as any).returning()

    await db.insert(endpointChannels).values(
      channelIds!.map((channelId) => ({
        endpointId: endpoint[0].id,
        channelId,
      })),
    )

    return NextResponse.json(endpoint[0])
  } catch (error) {
    if (error instanceof z.ZodError) {
      return new NextResponse(error.message, { status: 400 })
    }
    console.error("[ENDPOINTS_POST]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
}
