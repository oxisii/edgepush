import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { customAlphabet } from 'nanoid'
import { formatZoneDate } from "@/lib/timezone"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const PBKDF2_ITERATIONS = 100000
const PBKDF2_KEY_LENGTH_BITS = 256
const PBKDF2_SALT_BYTES = 16
const PBKDF2_PREFIX = `pbkdf2$${PBKDF2_ITERATIONS}$`

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

async function derivePbkdf2(password: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations },
    key,
    PBKDF2_KEY_LENGTH_BITS,
  )
  return bytesToHex(new Uint8Array(bits))
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(PBKDF2_SALT_BYTES)
  crypto.getRandomValues(salt)
  const saltHex = bytesToHex(salt)
  const hash = await derivePbkdf2(password, saltHex, PBKDF2_ITERATIONS)
  return `${PBKDF2_PREFIX}${saltHex}$${hash}`
}

export function isLegacyPasswordHash(hashedPassword: string): boolean {
  return !hashedPassword.startsWith(PBKDF2_PREFIX)
}

async function legacyHashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder()
  const salt = process.env.AUTH_SECRET || ''
  const data = encoder.encode(password + salt)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

export async function comparePassword(password: string, hashedPassword: string): Promise<boolean> {
  if (isLegacyPasswordHash(hashedPassword)) {
    return (await legacyHashPassword(password)) === hashedPassword
  }
  const parts = hashedPassword.split("$")
  if (parts.length !== 4) return false
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1000000) return false
  const hash = await derivePbkdf2(password, parts[2], iterations)
  return hash === parts[3]
}

export function setNestedValue(obj: any, path: string, value: any) {
  const keys = path.split('.')
  let current = obj
  
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i]
    if (!(key in current)) {
      current[key] = {}
    }
    current = current[key]
  }
  
  current[keys[keys.length - 1]] = value
}

export function getNestedValue(obj: any, path: string) {
  const keys = path.split('.')
  let value = obj
  
  for (const key of keys) {
    if (value === undefined || value === null) return undefined
    value = value[key]
  }
  
  return value
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function matchesKeywords(searchQuery: string, fields: (string | undefined | null)[]): boolean {
  if (!searchQuery.trim()) return true
  const searchContent = fields.join(" ").toLowerCase()
  const keywords = searchQuery.toLowerCase().split(/\s+/)
  return keywords.every((keyword) => searchContent.includes(keyword))
}

const urlFriendlyAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const generateId = customAlphabet(urlFriendlyAlphabet, 16)

export function formatDate(date: Date | string, timeZone?: string) {
  return formatZoneDate(date, timeZone);
}
