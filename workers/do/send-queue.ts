// 按需连接模式下的持久化待发队列：发送失败先当场重试一次，仍失败则落 DO 存储，
// 分别隔 30 秒、2 分钟、10 分钟各重试一次，三次都失败就标记保留（retained），
// 在状态页可见，不会悄悄丢掉。队列必须持久化在 DO storage，重启不丢。

export const PENDING_SEND_KEY = "pendingSends"

export const QUEUED_RETRY_MESSAGE = "已加入待发队列，将按 30 秒/2 分钟/10 分钟重试"

// 队列内的重试间隔：30 秒 / 2 分钟 / 10 分钟
export const RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000] as const
export const MAX_QUEUE_RETRIES = RETRY_DELAYS_MS.length

export interface PendingSend {
  id: string
  kind: "text" | "media"
  to: string
  content?: string
  media?: Record<string, unknown>
  attempts: number
  nextRetryAt: number
  status: "pending" | "retained"
  lastError: string | null
  createdAt: number
  updatedAt: number
}

export interface SendQueueRuntime {
  readonly storage: DurableObjectStorage
  waitUntil(promise: Promise<unknown>): void
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function loadPendingSends(storage: DurableObjectStorage): Promise<PendingSend[]> {
  return (await storage.get<PendingSend[]>(PENDING_SEND_KEY)) ?? []
}

export async function savePendingSends(storage: DurableObjectStorage, queue: PendingSend[]): Promise<void> {
  await storage.put(PENDING_SEND_KEY, queue)
}

async function scheduleAlarmAt(runtime: SendQueueRuntime, time: number): Promise<void> {
  const current = await runtime.storage.getAlarm()
  if (current == null || current > time) {
    await runtime.storage.setAlarm(time)
  }
}

export async function enqueuePendingSend(
  runtime: SendQueueRuntime,
  entry: { id: string; kind: "text" | "media"; to: string; content?: string; media?: Record<string, unknown> },
  error: unknown,
): Promise<PendingSend> {
  const now = Date.now()
  const item: PendingSend = {
    ...entry,
    attempts: 0,
    nextRetryAt: now + RETRY_DELAYS_MS[0],
    status: "pending",
    lastError: errorText(error),
    createdAt: now,
    updatedAt: now,
  }
  const queue = await loadPendingSends(runtime.storage)
  queue.push(item)
  await savePendingSends(runtime.storage, queue)
  await scheduleAlarmAt(runtime, item.nextRetryAt)
  return item
}

// 处理所有到期的待发条目；sendOne 负责真正发出一条（成功 resolve，失败 reject）。
// 返回本次成功发出的条数。单条失败按时间表推进重试，三次都失败标记 retained。
export async function processDueSends(
  runtime: SendQueueRuntime,
  sendOne: (item: PendingSend) => Promise<void>,
  now = Date.now(),
): Promise<{ sent: number; remaining: number }> {
  const queue = await loadPendingSends(runtime.storage)
  const due = queue.filter((item) => item.status === "pending" && item.nextRetryAt <= now)
  if (due.length === 0) {
    return { sent: 0, remaining: queue.filter((item) => item.status === "pending").length }
  }

  let sent = 0
  const nextQueue: PendingSend[] = []
  let nextAlarm: number | null = null
  for (const item of queue) {
    if (item.status !== "pending" || item.nextRetryAt > now) {
      nextQueue.push(item)
      if (item.status === "pending" && (nextAlarm === null || item.nextRetryAt < nextAlarm)) {
        nextAlarm = item.nextRetryAt
      }
      continue
    }
    try {
      await sendOne(item)
      sent += 1
    } catch (error) {
      item.attempts += 1
      item.lastError = errorText(error)
      item.updatedAt = now
      if (item.attempts >= MAX_QUEUE_RETRIES) {
        item.status = "retained"
        item.nextRetryAt = 0
        nextQueue.push(item)
      } else {
        item.nextRetryAt = now + RETRY_DELAYS_MS[item.attempts]
        nextQueue.push(item)
        if (nextAlarm === null || item.nextRetryAt < nextAlarm) {
          nextAlarm = item.nextRetryAt
        }
      }
    }
  }
  await savePendingSends(runtime.storage, nextQueue)
  if (nextAlarm !== null) {
    await scheduleAlarmAt(runtime, nextAlarm)
  }
  return { sent, remaining: nextQueue.filter((item) => item.status === "pending").length }
}

export interface QueueSnapshot {
  pending: number
  retained: PendingSend[]
}

export async function queueSnapshot(storage: DurableObjectStorage): Promise<QueueSnapshot> {
  const queue = await loadPendingSends(storage)
  return {
    pending: queue.filter((item) => item.status === "pending").length,
    retained: queue.filter((item) => item.status === "retained"),
  }
}

// 发送入口：当场重试一次，仍失败则进持久化队列。isPermanent 为真的错误（如无权限）直接抛出不入队。
export async function sendWithRetryQueue(
  runtime: SendQueueRuntime,
  entry: { id: string; kind: "text" | "media"; to: string; content?: string; media?: Record<string, unknown> },
  sendOnce: () => Promise<void>,
  isPermanent: (error: unknown) => boolean = () => false,
): Promise<{ queued: boolean; error?: string }> {
  try {
    await sendOnce()
    return { queued: false }
  } catch (firstError) {
    if (isPermanent(firstError)) throw firstError
  }
  try {
    await sendOnce()
    return { queued: false }
  } catch (secondError) {
    if (isPermanent(secondError)) throw secondError
    await enqueuePendingSend(runtime, entry, secondError)
    return { queued: true, error: errorText(secondError) }
  }
}

// DO 内串行化：同一条连接上的多次发送按顺序排队，不并发写
export function createSendSerializer() {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const result = tail.then(fn, fn)
    tail = result.catch(() => {})
    return result
  }
}
