import { NextResponse } from "next/server"

export async function GET() {
  return NextResponse.json({ code: 200, message: "pong", timestamp: Date.now() })
}
