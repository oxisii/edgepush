import type { NextRequest } from "next/server"
import { getDb } from "@/lib/db"
import { barkErrorResponse, handleBarkGet } from "@/lib/bark-compat"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ endpointId: string; segments: string[] }> },
) {
  const { endpointId, segments } = await params
  if (segments.length === 1) {
    return handleBarkGet(getDb(), request, endpointId, undefined, segments[0])
  }
  if (segments.length === 2) {
    return handleBarkGet(getDb(), request, endpointId, segments[0], segments[1])
  }
  return barkErrorResponse(404, "路径不存在")
}
