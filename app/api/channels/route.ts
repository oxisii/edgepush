import { getValidSession } from "@/lib/auth-guard"
import { getDb } from "@/lib/db"
import { channels, insertChannelSchema } from "@/lib/db/schema/channels"
import { generateId } from "@/lib/utils"
import { eq } from "drizzle-orm"
import { NextResponse } from "next/server"
import { z } from "zod"
import { NO_STORE_HEADERS } from "@/lib/no-store"


export async function GET() {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const channelList = await db.query.channels.findMany({
      where: eq(channels.userId, session.user.id!),
      orderBy: (channels, { desc }) => [desc(channels.createdAt)],
    })

    return NextResponse.json(channelList, { headers: { ...NO_STORE_HEADERS } })
  } catch (error) {
    console.error("[CHANNELS_GET]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
}

// 创建新渠道
export async function POST(req: Request) {
  try {
    const db = await getDb()
    const session = await getValidSession()
    if (!session?.user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const json = await req.json() as {
      name: string
      type: string
      webhook: string | null
      secret: string | null
      corpId: string | null
      agentId: string | null
      botToken: string | null
      chatId: string | null
      config: string | null
      subscribedEvents?: string | null
      silentEnabled?: boolean
      silentStart?: string | null
      silentEnd?: string | null
    }

    const body = insertChannelSchema.parse({
      ...json,
      id: generateId(),
      userId: session.user.id!,
      status: "active" as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    })

    const channel = await db.insert(channels).values(body as any).returning()

    return NextResponse.json(channel[0], { headers: { ...NO_STORE_HEADERS } })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return new NextResponse(error.message, { status: 400 })
    }
    console.error("[CHANNELS_POST]", error)
    return new NextResponse("Internal Error", { status: 500 })
  }
} 