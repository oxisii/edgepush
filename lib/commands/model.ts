import { eq } from "drizzle-orm"
import { appSettings } from "@/lib/db/schema/push-history"
import type { PushDb } from "@/lib/push"

export const AI_COMMAND_DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
export const AI_MODEL_KEY = "ai_command_model"
export const MAX_AI_MODEL_NAME = 80

export interface AiModelPreset {
  value: string
  label: string
}

export const AI_MODEL_PRESETS: AiModelPreset[] = [
  { value: AI_COMMAND_DEFAULT_MODEL, label: "Llama 3.3 70B（默认）" },
  { value: "@cf/meta/llama-3.1-8b-instruct", label: "Llama 3.1 8B（轻量）" },
  { value: "@cf/mistralai/mistral-small-3.1-24b-instruct", label: "Mistral Small 3.1 24B" },
  { value: "@cf/google/gemma-3-12b-it", label: "Gemma 3 12B" },
]

export function isValidAiModelName(value: string): boolean {
  const name = value.trim()
  if (!name || name.length > MAX_AI_MODEL_NAME) return false
  return /^[@a-zA-Z0-9][a-zA-Z0-9@/._:\-]*$/.test(name)
}

export function normalizeAiModelName(value: string | null | undefined): string {
  const name = String(value ?? "").trim()
  return isValidAiModelName(name) ? name : AI_COMMAND_DEFAULT_MODEL
}

export async function getAiCommandModel(db: PushDb): Promise<string> {
  try {
    const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, AI_MODEL_KEY) })
    return normalizeAiModelName(row?.value)
  } catch (error) {
    console.warn("[commands] read ai model failed", error)
    return AI_COMMAND_DEFAULT_MODEL
  }
}

export async function setAiCommandModel(db: PushDb, value: string): Promise<void> {
  const name = value.trim()
  if (!isValidAiModelName(name)) throw new Error("invalid_ai_model")
  if (name === AI_COMMAND_DEFAULT_MODEL) {
    await db.delete(appSettings).where(eq(appSettings.key, AI_MODEL_KEY))
    return
  }
  const now = new Date().toISOString()
  await db
    .insert(appSettings)
    .values({ key: AI_MODEL_KEY, value: name, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: name, updatedAt: now } })
}
