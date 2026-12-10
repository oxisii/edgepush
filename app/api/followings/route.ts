import { NextRequest, NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { followings, FOLLOWING_TYPES, type FollowingType } from "@/lib/db/schema/followings"
import { endpoints } from "@/lib/db/schema/endpoints"
import { requireUserId } from "@/lib/api-auth"
import { generateId } from "@/lib/utils"
import { z } from "zod"
import {
  FeedError,
  fetchAndParseFeed,
  githubReleasesAtomUrl,
  parseGithubInput,
  resolveRssSourceUrl,
} from "@/lib/following/feeds"
import { recordInitialItems } from "@/lib/following/run"

const createSchema = z.object({
  type: z.enum(FOLLOWING_TYPES),
  source: z.string().min(1, "请填写源地址"),
  name: z.string().max(100).optional(),
  targetId: z.string().min(1, "请选择推送目标接口"),
  notify: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const list = await db.query.followings.findMany({
    where: eq(followings.userId, userId),
    orderBy: [desc(followings.createdAt)],
  })
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = createSchema.parse(await request.json())
    const db = getDb()

    const endpoint = await db.query.endpoints.findFirst({
      where: and(eq(endpoints.id, parsed.targetId), eq(endpoints.userId, userId)),
    })
    if (!endpoint) {
      return NextResponse.json({ error: "推送目标接口不存在" }, { status: 400 })
    }

    let sourceUrl: string
    let sourceLabel: string
    let feedTitle = ""

    if (parsed.type === "github") {
      const repo = parseGithubInput(parsed.source)
      if (!repo) {
        return NextResponse.json({ error: "请输入有效的 GitHub 仓库（owner/repo 或仓库链接）" }, { status: 400 })
      }
      sourceUrl = githubReleasesAtomUrl(repo.owner, repo.repo)
      sourceLabel = `${repo.owner}/${repo.repo}`
    } else {
      sourceUrl = await resolveRssSourceUrl(parsed.source)
      sourceLabel = parsed.source.trim()
    }

    // 创建时先拉一次：校验源可用，并把当前已有条目记为已见（不推送）
    let initialItems: Awaited<ReturnType<typeof fetchAndParseFeed>>["feed"]["items"] = []
    try {
      const { feed } = await fetchAndParseFeed(sourceUrl)
      initialItems = feed.items
      feedTitle = feed.title
    } catch (error) {
      if (error instanceof FeedError && (error.code === "not-found" || error.code === "gone")) {
        return NextResponse.json(
          {
            error:
              parsed.type === "github"
                ? "仓库不存在、是私有仓库，或从未发布过 Release（只支持公开仓库的 Releases）"
                : error.message,
          },
          { status: 400 },
        )
      }
      throw error
    }

    const now = new Date().toISOString()
    const name =
      parsed.name?.trim() ||
      (parsed.type === "github" ? sourceLabel : feedTitle || safeHostname(sourceUrl) || sourceLabel)

    const row = {
      id: generateId(),
      userId,
      name,
      type: parsed.type as FollowingType,
      sourceUrl,
      sourceLabel,
      targetId: parsed.targetId,
      notify: parsed.notify ?? true,
      includePrerelease: parsed.includePrerelease ?? false,
      status: "active" as const,
      createdAt: now,
      updatedAt: now,
    }
    await db.insert(followings).values(row)
    await recordInitialItems(getDb(), row.id, initialItems, new Date())

    return NextResponse.json(
      { ...row, initialItemCount: initialItems.length },
      { status: 201 },
    )
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message ?? "参数错误" }, { status: 400 })
    }
    if (error instanceof FeedError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error("[FOLLOWINGS_POST]", error)
    return NextResponse.json({ error: "创建失败" }, { status: 500 })
  }
}

function safeHostname(url: string) {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}
