export class HttpBodyLimitError extends Error {
  constructor(message = "内容超过大小限制") {
    super(message)
    this.name = "HttpBodyLimitError"
  }
}

export const FEED_BODY_LIMIT_BYTES = 2 * 1024 * 1024
export const CHECK_BODY_LIMIT_BYTES = 1024 * 1024
export const WEBHOOK_BODY_LIMIT_BYTES = 256 * 1024

export async function readStreamLimited(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string> {
  if (!stream) return ""
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new HttpBodyLimitError()
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  let total = 0
  for (const chunk of chunks) total += chunk.byteLength
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

export async function readBodyLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return await response.text()
  return readStreamLimited(response.body, maxBytes)
}

export async function readRequestBodyLimited(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "")
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpBodyLimitError()
  }
  if (!request.body) return await request.text()
  return readStreamLimited(request.body, maxBytes)
}
