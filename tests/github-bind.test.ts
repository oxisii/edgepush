import { describe, expect, it } from "vitest"
import {
  GH_BIND_STATE_COOKIE,
  bindStateCookie,
  buildGithubAuthorizeUrl,
  clearBindStateCookie,
  githubBindCallbackUrl,
  isGithubBindCallback,
  readCookie,
} from "@/lib/github-bind"
import {
  clearGithubLogin,
  resolveGithubSigninDecision,
  saveGithubBinding,
  unbindGithub,
  type GithubIdentity,
  type ProfileUser,
} from "@/lib/profile-service"
import { parseUserAgent } from "@/lib/user-agent"

function baseUser(overrides: Partial<ProfileUser> = {}): ProfileUser {
  return {
    id: "u1",
    name: "Roye",
    username: "owner",
    email: null,
    emailVerified: null,
    image: null,
    password: "hashed",
    ...overrides,
  }
}

function identity(overrides: Partial<GithubIdentity> = {}): GithubIdentity {
  return {
    id: "123456",
    login: "chuyiyue",
    avatarUrl: "https://avatars.example/u.png",
    name: "Roye",
    email: "roye@example.com",
    ...overrides,
  }
}

function bindDbStub(captured: Record<string, any> = {}) {
  return {
    db: {
      delete: (table: any) => ({
        where: async (w: any) => {
          captured.deletes = captured.deletes ?? []
          captured.deletes.push({ table, where: w })
        },
      }),
      insert: (table: any) => ({
        values: (v: any) => {
          captured.inserts = captured.inserts ?? []
          captured.inserts.push({ table, values: v })
          return {
            onConflictDoUpdate: async ({ set }: any) => {
              captured.conflicts = captured.conflicts ?? []
              captured.conflicts.push({ table, set })
            },
            onConflictDoNothing: async () => {},
          }
        },
      }),
      update: (table: any) => ({
        set: (patch: any) => ({
          where: async () => {
            captured.updates = captured.updates ?? []
            captured.updates.push({ table, patch })
          },
        }),
      }),
      query: {
        appSettings: {
          findFirst: async () => null,
        },
      },
    } as any,
    captured,
  }
}

describe("resolveGithubSigninDecision", () => {
  it("无用户时允许引导创建首个账号", () => {
    expect(resolveGithubSigninDecision({ anyUser: false, boundId: null }, "1")).toBe("allow")
  })

  it("已绑定账号匹配时允许", () => {
    expect(resolveGithubSigninDecision({ anyUser: true, boundId: "1" }, "1")).toBe("allow")
  })

  it("未绑定的其他账号被拒绝", () => {
    expect(resolveGithubSigninDecision({ anyUser: true, boundId: null }, "2")).toBe("deny")
    expect(resolveGithubSigninDecision({ anyUser: true, boundId: "1" }, "2")).toBe("deny")
  })
})

describe("saveGithubBinding", () => {
  it("替换旧绑定并写入登录名与头像", async () => {
    const { db, captured } = bindDbStub()
    await saveGithubBinding(db, baseUser(), identity())
    expect(captured.deletes).toHaveLength(1)
    const insert = captured.inserts.find((i: any) => i.values.provider === "github")
    expect(insert).toMatchObject({
      values: { userId: "u1", provider: "github", providerAccountId: "123456", type: "oauth" },
    })
    const loginInsert = captured.inserts.find((i: any) => i.values.key === "github_login")
    expect(loginInsert.values.value).toBe("chuyiyue")
    expect(captured.updates[0].patch).toEqual({
      image: "https://avatars.example/u.png",
      email: "roye@example.com",
    })
  })

  it("自定义头像不被 GitHub 头像覆盖", async () => {
    const { db, captured } = bindDbStub()
    const user = baseUser({ image: "data:image/png;base64,AAAA" })
    await saveGithubBinding(db, user, identity())
    expect(captured.updates[0].patch).toEqual({ email: "roye@example.com" })
  })

  it("已有邮箱与非自定义头像保持邮箱不变、头像刷新", async () => {
    const { db, captured } = bindDbStub()
    const user = baseUser({ email: "keep@example.com", image: "https://old.example/a.png" })
    await saveGithubBinding(db, user, identity())
    expect(captured.updates[0].patch).toEqual({ image: "https://avatars.example/u.png" })
  })
})

describe("unbindGithub", () => {
  it("仅删除该用户绑定并清除登录名", async () => {
    const { db, captured } = bindDbStub()
    await unbindGithub(db, "u1")
    expect(captured.deletes).toHaveLength(2)
    const deleteParams = (node: unknown, out: any[] = []): any[] => {
      if (!node || typeof node !== "object") return out
      if ((node as any).constructor?.name === "Param") {
        out.push((node as any).value)
        return out
      }
      const chunks = (node as any).queryChunks
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) deleteParams(chunk, out)
      }
      return out
    }
    expect(deleteParams(captured.deletes[0].where)).toEqual(["github", "u1"])
  })
})

describe("clearGithubLogin", () => {
  it("删除登录名设置", async () => {
    const { db, captured } = bindDbStub()
    await clearGithubLogin(db)
    expect(captured.deletes).toHaveLength(1)
  })
})

describe("GitHub 绑定流程工具", () => {
  it("回调地址复用登录回调路径", () => {
    expect(githubBindCallbackUrl("http://localhost:3000")).toBe(
      "http://localhost:3000/api/auth/callback/github",
    )
  })

  it("授权地址携带客户端、回调、范围与状态", () => {
    const url = buildGithubAuthorizeUrl({
      clientId: "cid",
      redirectUri: "http://localhost:3000/api/auth/callback/github",
      state: "st",
    })
    const parsed = new URL(url)
    expect(parsed.origin + parsed.pathname).toBe("https://github.com/login/oauth/authorize")
    expect(parsed.searchParams.get("client_id")).toBe("cid")
    expect(parsed.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback/github",
    )
    expect(parsed.searchParams.get("scope")).toBe("read:user user:email")
    expect(parsed.searchParams.get("state")).toBe("st")
  })

  it("绑定状态 Cookie 为 HttpOnly 且短时效", () => {
    const cookie = bindStateCookie("st", false)
    expect(cookie).toContain(`${GH_BIND_STATE_COOKIE}=st`)
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("SameSite=Lax")
    expect(cookie).toContain("Max-Age=900")
    expect(cookie).not.toContain("Secure")
  })

  it("清除 Cookie 立即过期", () => {
    expect(clearBindStateCookie(true)).toContain("Max-Age=0")
    expect(clearBindStateCookie(true)).toContain("Secure")
  })

  it("readCookie 解析多段 Cookie 头", () => {
    const header = "a=1; onpush_gh_bind_state=st%20x; b=2"
    expect(readCookie(header, GH_BIND_STATE_COOKIE)).toBe("st x")
    expect(readCookie(header, "missing")).toBeNull()
    expect(readCookie(null, GH_BIND_STATE_COOKIE)).toBeNull()
  })

  it("仅带状态 Cookie 的回调路径才进入绑定处理", () => {
    const mk = (path: string, cookie: string | null) =>
      new Request(`http://localhost:3000${path}`, {
        headers: cookie ? { cookie } : {},
      })
    const withCookie = mk(
      "/api/auth/callback/github?code=c",
      `${GH_BIND_STATE_COOKIE}=st`,
    )
    expect(isGithubBindCallback(withCookie)).toBe(true)
    expect(isGithubBindCallback(mk("/api/auth/callback/github?code=c", null))).toBe(false)
    expect(
      isGithubBindCallback(mk("/api/auth/callback/credentials", `${GH_BIND_STATE_COOKIE}=st`)),
    ).toBe(false)
  })
})

describe("parseUserAgent", () => {
  it("Windows Chrome 识别为桌面设备", () => {
    const info = parseUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    )
    expect(info).toEqual({ browser: "Chrome 120", os: "Windows 10/11", device: "桌面设备" })
  })

  it("iPhone Safari 识别为手机", () => {
    const info = parseUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    )
    expect(info.browser).toBe("Safari 17")
    expect(info.os).toBe("iOS 17")
    expect(info.device).toBe("手机")
  })

  it("Mac Edge 识别为桌面设备", () => {
    const info = parseUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
    )
    expect(info).toEqual({ browser: "Edge 120", os: "macOS 10.15", device: "桌面设备" })
  })

  it("空 UA 返回空信息", () => {
    expect(parseUserAgent("")).toEqual({ browser: null, os: null, device: null })
    expect(parseUserAgent(null)).toEqual({ browser: null, os: null, device: null })
  })
})
