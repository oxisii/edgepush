/**
 * 5 段 cron 表达式解析（分 时 日 月 周），支持 * 、*\/n、a-b、a,b,c、单值。
 * 日与周同时受限时按标准 cron 采用 OR 语义。
 */

interface CronField {
  values: Set<number>
  restricted: boolean
}

export interface ParsedCron {
  minute: CronField
  hour: CronField
  dom: CronField
  month: CronField
  dow: CronField
}

function parseField(expr: string, min: number, max: number, dowMap?: Record<number, number>): CronField {
  const values = new Set<number>()
  let restricted = false
  for (const part of expr.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const [rangePart, stepPart] = trimmed.split("/")
    const step = stepPart ? parseInt(stepPart, 10) : 1
    if (!Number.isFinite(step) || step <= 0) {
      throw new Error(`非法 cron 步长: ${trimmed}`)
    }
    let start = min
    let end = max
    if (rangePart && rangePart !== "*") {
      restricted = true
      const [a, b] = rangePart.split("-")
      start = parseInt(a, 10)
      end = b !== undefined ? parseInt(b, 10) : start
      if (dowMap) {
        if (dowMap[start] !== undefined) start = dowMap[start]
        if (dowMap[end] !== undefined) end = dowMap[end]
      }
    } else if (rangePart === "*") {
      restricted = false
    } else {
      restricted = true
      start = end = parseInt(rangePart, 10)
      if (dowMap && dowMap[start] !== undefined) start = end = dowMap[start]
    }
    for (let v = start; v <= end; v += step) {
      if (v >= min && v <= max) values.add(v)
    }
  }
  if (values.size === 0) {
    throw new Error(`非法 cron 字段: ${expr}`)
  }
  return { values, restricted }
}

export function parseCron(expr: string): ParsedCron {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) {
    throw new Error(`cron 表达式必须为 5 段: ${expr}`)
  }
  return {
    minute: parseField(fields[0], 0, 59),
    hour: parseField(fields[1], 0, 23),
    dom: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12),
    dow: parseField(fields[4], 0, 7, { 7: 0 }),
  }
}

export function cronMatches(parsed: ParsedCron, date: Date): boolean {
  const minute = date.getUTCMinutes()
  const hour = date.getUTCHours()
  const dom = date.getUTCDate()
  const month = date.getUTCMonth() + 1
  const dow = date.getUTCDay()
  if (!parsed.minute.values.has(minute)) return false
  if (!parsed.hour.values.has(hour)) return false
  if (!parsed.month.values.has(month)) return false
  const domMatch = parsed.dom.values.has(dom)
  const dowMatch = parsed.dow.values.has(dow)
  if (parsed.dom.restricted && parsed.dow.restricted) {
    return domMatch || dowMatch
  }
  return domMatch && dowMatch
}

/** 计算 after 之后（不含 after 当分钟）的下一个触发时间，最多向后扫 366 天 */
export function cronNextAfter(expr: string, after: Date): Date | null {
  const parsed = parseCron(expr)
  const cursor = new Date(Math.floor(after.getTime() / 60000) * 60000 + 60000)
  const limit = cursor.getTime() + 366 * 24 * 60 * 60000
  while (cursor.getTime() <= limit) {
    if (cronMatches(parsed, cursor)) return cursor
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
  }
  return null
}

export function isValidCron(expr: string): boolean {
  try {
    parseCron(expr)
    return true
  } catch {
    return false
  }
}
