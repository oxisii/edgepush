import { auth } from "@/lib/auth"
import { getCmccGatewayStatus, isCmccKeyConfigured } from "@/lib/cmcc/gateway"
import { NextResponse } from "next/server"

export async function GET() {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }

    const configured = isCmccKeyConfigured()
    if (!configured) {
      return NextResponse.json({
        ok: true,
        configured: false,
        connected: false,
        authenticated: false,
        hasRecipient: false,
        recipient: null,
        lastError: null,
      })
    }

    const status = await getCmccGatewayStatus()
    return NextResponse.json({ ...status, configured: true })
  } catch (error) {
    console.error("[CMCC_STATUS]", error)
    const message = error instanceof Error ? error.message : "status_failed"
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }
}
