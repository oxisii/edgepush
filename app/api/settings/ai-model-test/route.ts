import { getCloudflareContext } from "@opennextjs/cloudflare"
import { NextResponse } from "next/server"
import { requireOwner } from "@/lib/api-auth"
import { probeAiModel, type AiLike } from "@/lib/commands/ai"
import { isValidAiModelName, MAX_AI_MODEL_NAME } from "@/lib/commands/model"

export async function POST(request: Request) {
  const userId = await requireOwner()
  if (userId instanceof NextResponse) return userId

  const body = (await request.json().catch(() => ({}))) as { model?: string }
  const model = String(body.model || "").trim()
  if (!model) {
    return NextResponse.json({ ok: false, message: "请先填写模型名" }, { status: 400 })
  }
  if (!isValidAiModelName(model)) {
    return NextResponse.json(
      { ok: false, message: `模型名不合法，最多 ${MAX_AI_MODEL_NAME} 个字符且只能包含字母、数字和 @ / . _ : -` },
      { status: 400 },
    )
  }

  const ai = (getCloudflareContext().env as CloudflareEnv).AI as AiLike | undefined
  if (!ai) {
    return NextResponse.json({ ok: false, message: "当前环境没有可用的 AI 服务" }, { status: 409 })
  }

  const usable = await probeAiModel(ai, model)
  return NextResponse.json({ ok: usable, model, message: usable ? "模型可用" : "模型不可用" })
}
