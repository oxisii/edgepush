import type { MessageTemplate, TemplateField } from "@/lib/channels/base"
import { getNestedValue, setNestedValue } from "@/lib/utils"

const TYPE_KEYS = ["msgtype", "msg_type", "parse_mode"]

interface FlatEntry {
  path: string
  value: any
}

function getMessageTypeKey(message: Record<string, any>): string | undefined {
  return TYPE_KEYS.find((key) => typeof message[key] === "string")
}

function templateTypeMarker(template: MessageTemplate): { key: string; value: string } | undefined {
  for (const field of template.fields) {
    if (
      field.component === "hidden" &&
      typeof field.defaultValue === "string" &&
      TYPE_KEYS.includes(field.key)
    ) {
      return { key: field.key, value: field.defaultValue }
    }
  }
  return undefined
}

function flatten(value: any, prefix = "", out: FlatEntry[] = []): FlatEntry[] {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out)
    }
  } else {
    out.push({ path: prefix, value })
  }
  return out
}

function templateCoversMessage(template: MessageTemplate, message: Record<string, any>): boolean {
  const known = new Set<string>(template.fields.map((field) => field.key))
  return flatten(message).every((entry) => known.has(entry.path))
}

function templateMatches(template: MessageTemplate, message: Record<string, any>): boolean {
  const messageTypeKey = getMessageTypeKey(message)
  const marker = templateTypeMarker(template)
  if (messageTypeKey && marker) {
    return marker.key === messageTypeKey && marker.value === message[messageTypeKey]
  }
  if (!messageTypeKey && !marker) {
    return templateCoversMessage(template, message)
  }
  return false
}

function isMarkdownType(type: string | undefined): boolean {
  if (!type) return false
  return /markdown/i.test(type) || type === "actionCard"
}

function collectStrings(value: any, depth = 0): string[] {
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed ? [trimmed] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectStrings(item, depth + 1))
  }
  if (value !== null && typeof value === "object" && depth < 6) {
    return Object.values(value).flatMap((item) => collectStrings(item, depth + 1))
  }
  return []
}

function stringifyValue(value: any): string | undefined {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) {
    const joined = collectStrings(value).join("\n")
    return joined || undefined
  }
  return undefined
}

function extractParts(message: Record<string, any>): { title?: string; body?: string } {
  const entries = flatten(message)
  const titleEntry = entries.find((entry) => /(^|\.)title$/i.test(entry.path))
  const bodyCandidates = entries
    .filter((entry) => /(^|\.)(content|text|body)$/i.test(entry.path) && entry.path !== titleEntry?.path)
    .sort((a, b) => {
      const aText = typeof stringifyValue(a.value) === "string" ? 0 : 1
      const bText = typeof stringifyValue(b.value) === "string" ? 0 : 1
      if (aText !== bText) return aText - bText
      return a.path.length - b.path.length
    })
  const bodyEntry = bodyCandidates[0]
  if (bodyEntry && stringifyValue(bodyEntry.value)) {
    return { title: titleEntry?.value, body: stringifyValue(bodyEntry.value) }
  }
  const rest = collectStrings(message).filter(
    (text, index, all) => !(index === all.indexOf(text) && text === titleEntry?.value),
  )
  return { title: titleEntry?.value, body: rest.join("\n") || undefined }
}

function pickBodyField(template: MessageTemplate): TemplateField | undefined {
  const candidates = template.fields.filter((field) =>
    /(^|\.)(content|text|body)$/i.test(field.key),
  )
  return (
    candidates.find((field) => field.required) ??
    candidates.find((field) => field.component !== "checkbox" && field.component !== "select") ??
    candidates[0]
  )
}

export function stripMarkdown(text: string): string {
  return text
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, "$1: $2")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/^\s{0,3}(#{1,6})\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*([-*_]\s*){3,}\s*$/gm, "")
    .replace(/^(\*|\+|-)\s+/gm, "- ")
    .replace(/\\([\\`*_{}\[\]()#+\-.!~])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

interface NormalizeOptions {
  stripMarkdown: boolean
  fallback: boolean
}

export function normalizeMessageForTemplate(
  message: Record<string, any>,
  template: MessageTemplate,
  options: NormalizeOptions,
): Record<string, any> {
  const result: Record<string, any> = {}
  const marker = templateTypeMarker(template)
  const bodyField = pickBodyField(template)
  const titleField = template.fields.find((field) => /(^|\.)title$/i.test(field.key))
  const parts = extractParts(message)
  const maybeStrip = (value: string) => (options.stripMarkdown ? stripMarkdown(value) : value)

  for (const field of template.fields) {
    if (field.component === "hidden") {
      continue
    }
    const value = getNestedValue(message, field.key)
    if (typeof value === "string") {
      setNestedValue(result, field.key, field === bodyField || field === titleField ? maybeStrip(value) : value)
    }
  }

  if (titleField && getNestedValue(result, titleField.key) === undefined && parts.title) {
    setNestedValue(result, titleField.key, maybeStrip(parts.title))
  }

  if (bodyField && getNestedValue(result, bodyField.key) === undefined) {
    const composed = [titleField ? undefined : parts.title, parts.body]
      .filter((value): value is string => Boolean(value))
      .map(maybeStrip)
      .join("\n\n")
    if (composed) {
      setNestedValue(result, bodyField.key, composed)
    }
  } else if (bodyField && parts.title && !titleField) {
    const existing = getNestedValue(result, bodyField.key)
    setNestedValue(result, bodyField.key, `${maybeStrip(parts.title)}\n\n${existing}`)
  }

  if (marker) {
    const messageMarker = typeof message[marker.key] === "string" ? message[marker.key] : undefined
    if (!options.fallback && messageMarker !== undefined) {
      setNestedValue(result, marker.key, messageMarker)
    } else if (marker.value === "text") {
      setNestedValue(result, marker.key, marker.value)
    }
  }

  return result
}

export function normalizeMessageForTemplates(templates: MessageTemplate[], message: any): any {
  if (!Array.isArray(templates) || templates.length === 0) return message
  if (message === null || typeof message !== "object" || Array.isArray(message)) return message

  const record = message as Record<string, any>
  const matched = templates.find((template) => templateMatches(template, record))

  if (matched && templateCoversMessage(matched, record)) {
    return message
  }

  const typeKey = getMessageTypeKey(record)
  const sourceType = typeKey ? record[typeKey] : undefined

  if (matched) {
    return normalizeMessageForTemplate(record, matched, {
      stripMarkdown: false,
      fallback: false,
    })
  }

  const fallback = templates.find((template) => template.type === "text") ?? templates[0]
  return normalizeMessageForTemplate(record, fallback, {
    stripMarkdown: isMarkdownType(sourceType),
    fallback: true,
  })
}
