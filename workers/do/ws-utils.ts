export function wsUpgradeUrl(url: string): string {
  return url.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:")
}

export function closeWs(ws: WebSocket | null, code: number, reason: string): void {
  try {
    ws?.close(code, reason)
  } catch {}
}

export function attachWsListeners(
  ws: WebSocket,
  runtime: { waitUntil(promise: Promise<unknown>): void },
  handlers: {
    onMessage(data: unknown): Promise<unknown>
    onClose(event: CloseEvent): void
    onError(): void
  },
): void {
  ws.addEventListener("message", (event) => {
    runtime.waitUntil(handlers.onMessage(event.data))
  })
  ws.addEventListener("close", (event) => {
    handlers.onClose(event)
  })
  ws.addEventListener("error", () => {
    handlers.onError()
  })
}

export async function singleFlightConnect(
  slot: { promise: Promise<void> | null },
  connect: () => Promise<void>,
): Promise<void> {
  if (slot.promise) return slot.promise
  const promise = connect()
  slot.promise = promise
  try {
    await promise
  } finally {
    if (slot.promise === promise) slot.promise = null
  }
}
