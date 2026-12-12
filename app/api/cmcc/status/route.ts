import { getCmccGatewayStatus, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { requireChannelUser } from "@/lib/api-auth"
import { loadRequestChannel } from "@/lib/db/queries"
import { errorText } from "@/lib/utils"
import { NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    const userId = await requireChannelUser()
    if (userId instanceof NextResponse) return userId

    const channel = await loadRequestChannel(request, userId)
    if (channel instanceof NextResponse) return channel

    const apiKey = String(channel.secret || "").trim()
    if (!isCmccKeyConfigured(apiKey)) {
      return NextResponse.json({
        ok: true,
        mode: "on-demand",
        configured: false,
        connected: false,
        authenticated: false,
        hasRecipient: false,
        recipient: null,
        pendingSends: 0,
        retainedSends: [],
        lastError: null,
      })
    }

    const status = await getCmccGatewayStatus(channel.id, apiKey)
    return NextResponse.json({ ...status, configured: true })
  } catch (error) {
    console.error("[CMCC_STATUS]", error)
    const message = errorText(error, "status_failed")
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
