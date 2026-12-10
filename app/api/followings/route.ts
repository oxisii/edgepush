import { NextRequest, NextResponse } from "next/server"
import { and, eq, inArray } from "drizzle-orm"
import { getDb } from "@/lib/db"
import { followings, followingChannels, FOLLOWING_TYPES, RSSHUB_TARGETS, type FollowingType } from "@/lib/db/schema/followings"
import { rsshubSettings } from "@/lib/db/schema/rsshub-settings"
import { channels } from "@/lib/db/schema/channels"
import { listFollowingsForUser } from "@/lib/db/queries"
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
import { buildRsshubUrl, rsshubRoute } from "@/lib/following/rsshub"
import { recordInitialItems } from "@/lib/following/run"

const createSchema = z.object({
  type: z.enum(FOLLOWING_TYPES),
  source: z.string().min(1, "请填写源地址"),
  /** type=rsshub 时必填：telegram / x / youtube */
  rsshubTarget: z.enum(RSSHUB_TARGETS).optional(),
  name: z.string().max(100).optional(),
  channelIds: z.array(z.string().min(1)).min(1, "至少选择一个推送通道"),
  notify: z.boolean().optional(),
  includePrerelease: z.boolean().optional(),
})

export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  const db = getDb()
  const list = await listFollowingsForUser(db, userId)
  return NextResponse.json(list)
}

export async function POST(request: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: "未授权访问" }, { status: 401 })
  try {
    const parsed = createSchema.parse(await request.json())
    const db = getDb()

    // rsshub 类型依赖实例设置，先检查，给出明确提示
    let rsshubConf: typeof rsshubSettings.$inferSelect | null | undefined = null
    if (parsed.type === "rsshub") {
      rsshubConf = await db.query.rsshubSettings.findFirst({
        where: eq(rsshubSettings.userId, userId),
      })
      if (!rsshubConf) {
        return NextResponse.json({ error: "请先在追踪页配置 RSSHub 实例地址" }, { status: 400 })
      }
    }

    // 推送通道：至少一个，且都必须是本用户自己的通道
    const uniqueChannelIds = [...new Set(parsed.channelIds)]
    const channelRows = await db.query.channels.findMany({
      where: and(inArray(channels.id, uniqueChannelIds), eq(channels.userId, userId)),
    })
    if (channelRows.length !== uniqueChannelIds.length) {
      return NextResponse.json({ error: "推送通道不存在" }, { status: 400 })
    }

    let sourceUrl: string
    let sourceLabel: string
    let feedTitle = ""
    let fetchUrl: string | null = null
    let rsshubTarget: (typeof RSSHUB_TARGETS)[number] | null = null
    let rsshubIdentifier: string | null = null

    if (parsed.type === "github") {
      const repo = parseGithubInput(parsed.source)
      if (!repo) {
        return NextResponse.json({ error: "请输入有效的 GitHub 仓库（owner/repo 或仓库链接）" }, { status: 400 })
      }
      sourceUrl = githubReleasesAtomUrl(repo.owner, repo.repo)
      sourceLabel = `${repo.owner}/${repo.repo}`
    } else if (parsed.type === "rsshub") {
      if (!parsed.rsshubTarget) {
        return NextResponse.json({ error: "请选择 RSSHub 追踪目标" }, { status: 400 })
      }
      let route: string
      try {
        route = rsshubRoute(parsed.rsshubTarget, parsed.source)
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "标识无效" }, { status: 400 })
      }
      rsshubTarget = parsed.rsshubTarget
      rsshubIdentifier = parsed.source.trim()
      // 库里只存路由路径，完整地址（含密钥）只在拉取时现场拼
      sourceUrl = route
      sourceLabel = rsshubIdentifier
      fetchUrl = buildRsshubUrl(rsshubConf!.baseUrl, route, rsshubConf!.accessKey)
    } else {
      sourceUrl = await resolveRssSourceUrl(parsed.source)
      sourceLabel = parsed.source.trim()
    }

    // 创建时先拉一次：校验源可用，并把当前已有条目记为已见（不推送）
    let initialItems: Awaited<ReturnType<typeof fetchAndParseFeed>>["feed"]["items"] = []
    try {
      const { feed } = await fetchAndParseFeed(fetchUrl ?? sourceUrl)
      initialItems = feed.items
      feedTitle = feed.title
    } catch (error) {
      if (error instanceof FeedError && (error.code === "not-found" || error.code === "gone")) {
        return NextResponse.json(
          {
            error:
              parsed.type === "github"
                ? "仓库不存在、是私有仓库，或从未发布过 Release（只支持公开仓库的 Releases）"
                : parsed.type === "rsshub"
                  ? `RSSHub 实例返回 ${error.httpStatus ?? ""}：路由不存在或该内容不可订阅`
                  : error.message,
          },
          { status: 400 },
        )
      }
      if (error instanceof FeedError && error.httpStatus === 403) {
        return NextResponse.json({ error: "RSSHub 实例返回 403：密钥无效或无权访问该路由" }, { status: 400 })
      }
      throw error
    }

    const now = new Date().toISOString()
    const name =
      parsed.name?.trim() ||
      (parsed.type === "github" ? sourceLabel : feedTitle || safeHostname(fetchUrl ?? sourceUrl) || sourceLabel)

    const row = {
      id: generateId(),
      userId,
      name,
      type: parsed.type as FollowingType,
      sourceUrl,
      sourceLabel,
      rsshubTarget,
      rsshubIdentifier,
      // 遗留列保留（回滚用），新关注写空串，推送走 following_channels
      targetId: "",
      notify: parsed.notify ?? true,
      includePrerelease: parsed.includePrerelease ?? false,
      status: "active" as const,
      createdAt: now,
      updatedAt: now,
    }
    await db.insert(followings).values(row)
    await db.insert(followingChannels).values(
      channelRows.map((channel) => ({
        followingId: row.id,
        channelId: channel.id,
      })),
    )
    await recordInitialItems(getDb(), row.id, initialItems, new Date())

    return NextResponse.json(
      {
        ...row,
        channels: channelRows.map((c) => ({ id: c.id, name: c.name, type: c.type })),
        initialItemCount: initialItems.length,
      },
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
