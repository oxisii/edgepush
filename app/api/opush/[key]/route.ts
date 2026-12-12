import { NextRequest } from "next/server"
import { handleOpushPush } from "@/lib/opush"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params
  return handleOpushPush(request, key, "[OPUSH]")
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params
  return handleOpushPush(request, key, "[OPUSH]")
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params
  return handleOpushPush(request, key, "[OPUSH]")
}
