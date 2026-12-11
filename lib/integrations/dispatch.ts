import { eq } from "drizzle-orm"
import { integrations, type Integration, type IntegrationProvider } from "@/lib/db/schema/integrations"
import { pushToTarget, type PushDb } from "@/lib/push"
import { normalizeEvent } from "./events"
import { verifyBearerToken, verifyGithubSignature, verifyStripeSignature, verifyTokenParam } from "./verify"

export interface DispatchResult {
  status: number
  body: Record<string, any>
}

function headerObj(request: Request): Record<string, string | null> {
  return {
    "x-hub-signature-256": request.headers.get("x-hub-signature-256"),
    "x-github-event": request.headers.get("x-github-event"),
    "stripe-signature": request.headers.get("stripe-signature"),
    authorization: request.headers.get("authorization"),
  }
}

export async function handleIntegrationWebhook(
  db: PushDb,
  provider: IntegrationProvider,
  integrationId: string,
  request: Request,
): Promise<DispatchResult> {
  const integration = await db.query.integrations.findFirst({
    where: eq(integrations.id, integrationId),
  })
  if (!integration || integration.provider !== provider) {
    return { status: 404, body: { error: "集成不存在" } }
  }
  if (!integration.isActive) {
    return { status: 403, body: { error: "集成已停用" } }
  }

  const rawBody = await request.text()
  let payload: any = {}
  try {
    payload = rawBody ? JSON.parse(rawBody) : {}
  } catch {
    return { status: 400, body: { error: "请求体不是合法 JSON" } }
  }

  const url = new URL(request.url)
  const headers = headerObj(request)

  // 验签
  if (provider === "github") {
    if (!(await verifyGithubSignature(rawBody, headers["x-hub-signature-256"], integration.secret))) {
      return { status: 401, body: { error: "签名校验失败" } }
    }
  } else if (provider === "stripe") {
    if (!(await verifyStripeSignature(rawBody, headers["stripe-signature"], integration.secret))) {
      return { status: 401, body: { error: "签名校验失败" } }
    }
  } else if (provider === "sentry") {
    if (!verifyTokenParam(url.searchParams.get("token"), integration.secret)) {
      return { status: 401, body: { error: "token 校验失败" } }
    }
  } else if (provider === "vercel") {
    if (!verifyBearerToken(headers.authorization, integration.secret)) {
      return { status: 401, body: { error: "Bearer token 校验失败" } }
    }
  }

  const event = normalizeEvent(provider, payload, headers)
  if (!event) {
    return { status: 200, body: { ignored: true } }
  }

  try {
    const result = await pushToTarget(db, integration.targetType, integration.targetId, event, integration.rule, {
      type: "integration",
      label: integration.name,
      userId: integration.userId,
      ip: request.headers.get("cf-connecting-ip"),
      userAgent: request.headers.get("user-agent"),
    })
    if (typeof (result as any).ok === "boolean" && !(result as any).ok) {
      return { status: 502, body: { error: (result as any).message ?? "推送失败" } }
    }
    return { status: 200, body: { ok: true, event: event.event } }
  } catch (error) {
    return {
      status: 500,
      body: { error: error instanceof Error ? error.message : "推送失败" },
    }
  }
}

export type { Integration }
