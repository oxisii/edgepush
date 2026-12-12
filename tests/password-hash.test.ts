import { describe, expect, it, beforeEach, afterAll } from "vitest"
import {
  comparePassword,
  hashPassword,
  isLegacyPasswordHash,
} from "@/lib/utils"
import { verifyCredentialsAndUpgrade } from "@/lib/profile-service"
import type { ProfileUser } from "@/lib/profile-service"

const ORIGINAL_SECRET = process.env.AUTH_SECRET

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret"
})

afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.AUTH_SECRET
  else process.env.AUTH_SECRET = ORIGINAL_SECRET
})

async function legacySha256(password: string): Promise<string> {
  const data = new TextEncoder().encode(password + (process.env.AUTH_SECRET || ""))
  const hash = await crypto.subtle.digest("SHA-256", data)
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

function userOf(password: string | null): ProfileUser {
  return {
    id: "u1",
    name: "Roye",
    username: "owner",
    email: null,
    emailVerified: null,
    image: null,
    password,
  } as ProfileUser
}

describe("PBKDF2 密码哈希", () => {
  it("新哈希带版本与盐，且同密码两次盐不同", async () => {
    const a = await hashPassword("correct horse battery")
    const b = await hashPassword("correct horse battery")
    expect(a.startsWith("pbkdf2$100000$")).toBe(true)
    expect(a).not.toBe(b)
    expect(isLegacyPasswordHash(a)).toBe(false)
  })

  it("新哈希校验正确密码通过、错误密码拒绝", async () => {
    const hashed = await hashPassword("correct horse battery")
    expect(await comparePassword("correct horse battery", hashed)).toBe(true)
    expect(await comparePassword("wrong password", hashed)).toBe(false)
  })

  it("旧 SHA-256 哈希仍可登录", async () => {
    const legacy = await legacySha256("old-password-1")
    expect(isLegacyPasswordHash(legacy)).toBe(true)
    expect(await comparePassword("old-password-1", legacy)).toBe(true)
    expect(await comparePassword("other-password", legacy)).toBe(false)
  })

  it("被篡改的哈希格式不通过校验", async () => {
    expect(await comparePassword("whatever", "pbkdf2$broken")).toBe(false)
  })
})

describe("登录校验旧哈希并升级", () => {
  it("旧哈希登录成功后写回 PBKDF2 新哈希", async () => {
    const updates: Array<{ table: unknown; patch: Record<string, unknown>; where: unknown }> = []
    const db = {
      update: (table: unknown) => ({
        set: (patch: Record<string, unknown>) => ({
          where: async (w: unknown) => {
            updates.push({ table, patch, where: w })
          },
        }),
      }),
    } as any
    const user = userOf(await legacySha256("old-password-1"))
    const ok = await verifyCredentialsAndUpgrade(db, user, "old-password-1")
    expect(ok).toBe(true)
    expect(updates).toHaveLength(1)
    expect(String(updates[0].patch.password).startsWith("pbkdf2$100000$")).toBe(true)
    expect(await comparePassword("old-password-1", String(updates[0].patch.password))).toBe(true)
  })

  it("新哈希登录不重复升级", async () => {
    const updates: unknown[] = []
    const db = {
      update: () => ({
        set: (patch: unknown) => ({
          where: async () => {
            updates.push(patch)
          },
        }),
      }),
    } as any
    const user = userOf(await hashPassword("brand-new-pass"))
    const ok = await verifyCredentialsAndUpgrade(db, user, "brand-new-pass")
    expect(ok).toBe(true)
    expect(updates).toHaveLength(0)
  })

  it("密码错误不升级也不通过", async () => {
    const updates: unknown[] = []
    const db = {
      update: () => ({
        set: (patch: unknown) => ({
          where: async () => {
            updates.push(patch)
          },
        }),
      }),
    } as any
    const user = userOf(await legacySha256("old-password-1"))
    expect(await verifyCredentialsAndUpgrade(db, user, "wrong")).toBe(false)
    expect(await verifyCredentialsAndUpgrade(db, userOf(null), "x")).toBe(false)
    expect(updates).toHaveLength(0)
  })
})
