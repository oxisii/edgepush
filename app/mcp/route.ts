import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { getDb } from "@/lib/db"
import { verifyMcpKey } from "@/lib/mcp/keys"
import { consumeRateLimit, MCP_RATE_LIMIT } from "@/lib/rate-limit"
import { createMcpServer } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: { "content-type": "application/json" },
  })
}

export async function POST(req: Request) {
  const header = req.headers.get("authorization") ?? ""
  const key = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : ""
  if (!key) return unauthorized()

  const db = getDb()
  const record = await verifyMcpKey(db, key)
  if (!record) return unauthorized()

  if (!(await consumeRateLimit(db, `rl:mcp:${record.id}`, MCP_RATE_LIMIT))) {
    return new Response(JSON.stringify({ error: "请求过于频繁" }), {
      status: 429,
      headers: { "content-type": "application/json" },
    })
  }

  const server = await createMcpServer(db, record.tier, {
    keyName: record.name,
    ip: req.headers.get("cf-connecting-ip"),
    userAgent: req.headers.get("user-agent"),
  })
  if (!server) {
    return new Response(JSON.stringify({ error: "no user" }), {
      status: 500,
      headers: { "content-type": "application/json" },
    })
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(req)
  } finally {
    await transport.close().catch(() => undefined)
  }
}

export async function GET() {
  return new Response(JSON.stringify({ error: "method not allowed" }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST" },
  })
}

export async function DELETE() {
  return new Response(JSON.stringify({ error: "method not allowed" }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST" },
  })
}
