export const SHORT_CONNECT_STATE_KEY = "shortConnectState"
export const SHORT_CONNECT_BASE_BACKOFF_MS = 5 * 60_000
export const SHORT_CONNECT_MAX_BACKOFF_MS = 60 * 60_000
export const SHORT_CONNECT_DRAIN_WAIT_MS = 1500

export interface ShortConnectState {
  failures: number
  pausedUntil: number
  lastSuccessAt: number | null
  lastError: string | null
}

export function emptyShortConnectState(): ShortConnectState {
  return { failures: 0, pausedUntil: 0, lastSuccessAt: null, lastError: null }
}

export function backoffDelayMs(failures: number): number {
  const f = Math.max(1, Math.floor(failures))
  return Math.min(SHORT_CONNECT_BASE_BACKOFF_MS * 2 ** (f - 1), SHORT_CONNECT_MAX_BACKOFF_MS)
}

export function nextShortConnectState(
  prev: ShortConnectState | undefined,
  ok: boolean,
  now: number,
  error?: string | null,
): ShortConnectState {
  const state = prev ?? emptyShortConnectState()
  if (ok) {
    return { failures: 0, pausedUntil: 0, lastSuccessAt: now, lastError: null }
  }
  const failures = state.failures + 1
  return {
    failures,
    pausedUntil: now + backoffDelayMs(failures),
    lastSuccessAt: state.lastSuccessAt,
    lastError: error ? String(error) : "short connect failed",
  }
}

export function isShortConnectPaused(state: ShortConnectState | undefined, now: number): boolean {
  return Boolean(state && state.pausedUntil > now)
}

export async function getShortConnectState(storage: DurableObjectStorage): Promise<ShortConnectState> {
  const stored = await storage.get<ShortConnectState>(SHORT_CONNECT_STATE_KEY)
  return stored ?? emptyShortConnectState()
}

export async function saveShortConnectState(storage: DurableObjectStorage, state: ShortConnectState): Promise<void> {
  await storage.put(SHORT_CONNECT_STATE_KEY, state)
}
