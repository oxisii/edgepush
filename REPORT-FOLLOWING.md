# OnPush 追踪（Following）第一期：GitHub 新版本 + RSS

分支 `feat/following-github-rss`，基底 `origin/main`（2f1639f）。按简报范围实现，未做 App Store、包管理器、部署、收款、每日摘要、服务集成卡片。

## 实现

### 数据模型（drizzle 迁移 `0016_shiny_risque.sql`，全新本地 D1 全量应用通过）

- `followings`：关注源。`type`（github/rss）、`sourceUrl`（实际拉取的 feed 地址）、`sourceLabel`（展示用）、`targetId`（推送目标，仅支持已有接口）、`notify`（推送开关/静音，默认开）、`includePrerelease`（仅 GitHub，默认关）、`status`（active/paused/invalid）、`consecutiveFailures`、`lastError`、`lastCheckedAt`、`etag`/`lastModified`（条件请求）、`latestItemTitle`/`latestItemUrl`。
- `following_items`：已见条目集合，`(following_id, item_id)` 唯一索引做去重。GitHub 条目标识取 atom entry id（含 tag），RSS 取 guid，无 guid 取 link。

### 检查与推送（`lib/following/`）

- `feeds.ts`：零依赖手写 Atom/RSS 解析（CDATA、实体、RDF）、GitHub 输入解析（`owner/repo` 或链接）、RSS 站点首页自动发现（`<link rel="alternate">`，找不到报错让用户贴直接地址）、条件请求拉取（If-None-Match/If-Modified-Since，15 秒超时）。
- `run.ts`：`checkFollowing`（单关注检查）与 `runFollowingSweep`（扫掠）。搭现有 `*/5` cron（`workers/index.ts`），未新增 trigger；每个关注按 `lastCheckedAt` 错峰，最多每 30 分钟查一次；paused/invalid 状态的直接不拉取。
- 去重口径：创建时拉一次源，把当前已有条目全部记为已见、不推送；之后只推新出现的。推送前先把条目记为已见，同一条目绝不重复推。
- 失败处理：404/410 → `status=invalid` 停止拉取；其余失败连续 5 次计数 → `status=paused` 自动暂停，页面显示已暂停，可手动恢复（或手动检查成功后自动恢复）。无进程内重试循环，下轮检查即 30 分钟后，天然退避。
- 出站纪律：只拉用户给的 feed 地址（GitHub 固定 releases.atom），UA 自报家门，支持条件请求省流量。
- 推送走所选接口的模板（`pushToTarget` → `${body.title}`/`${body.text}`），正文带摘要与原文链接。

### API

- `POST/GET /api/followings`：创建（校验源可用、无 Release 的仓库报错提示、记录现状不推送）与列表。
- `GET/PATCH/DELETE /api/followings/[id]`：改名称/推送目标/推送开关/含预发布，`resume: true` 恢复暂停或失效的关注。
- `POST /api/followings/[id]/run`：手动触发一次检查（忽略 30 分钟节流，成功后自动从暂停/失效恢复）。

### 页面

- 路由 `/following`（`app/(console)/following/`），列表展示类型、源、上次检查时间、最新条目、状态徽标、推送开关、恢复/检查/删除；新建对话框（选类型、贴链接、选接口、推送与预发布开关）。
- 侧栏「监控」分组下新增「追踪」入口（新 Rss 图标），中间件同步放行。

## 验收结果

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过（`/following` 路由正常生成）。
- `pnpm vitest run`：75 个测试全部通过（含新增 `tests/following-feeds.test.ts` 20 个：Atom/RSS 解析、guid 降级、CDATA、实体、预发布 tag 判断、GitHub 输入解析、RSS 发现、文本工具）。
- 迁移：`wrangler d1 migrations apply edgepush --local --persist-to /tmp/fresh-d1`（全新本地 D1）0000–0016 全量应用通过，`followings`/`following_items` 表就位。
- 本地 dev（next dev，webpack 模式）+ 本地 D1 实测，全部符合预期：
  1. 创建 GitHub 关注（vercel/next.js，真实 releases.atom）：10 个现有 release 全部记录为已见，hook 推送数 0（创建不推）。
  2. 创建 RSS 关注（本地可控 mock feed）：同上，创建不推。
  3. RSS 出现新条目后手动检查：`newItems:1, pushed:1`，webhook 收到 `{"title":"【更新】…","text":"…链接：…"}`。
  4. 同一条目再检查两次：`newItems:0`，hook 数不变（去重，绝不重复推）。
  5. GitHub 条件请求：第二次检查 `notModified:true`（304，ETag 生效）。
  6. 模拟 GitHub 新 release（删除该条目已见记录并清 ETag，对应真实场景 ETag 变化）：检查后推送 1 条，再检查不重复推。
  7. 推送开关关闭后出现新条目：检查正常、记录已见，但不推送（hook 数不变）。
  8. 连续失败（mock 返回 500）：1–4 次计数递增，第 5 次 `status=paused` 自动暂停。
  9. 404（mock 切 gone）：`status=invalid`，lastError 记录「订阅源不存在（404）」，停止拉取。
  10. resume 后恢复 active；贴站点首页自动发现 RSS 地址；不存在的仓库创建返回明确报错；`GET /following` 页面 200 正常渲染。
- lint：新文件零警告（存量 4 个警告与本期无关）。

## 已知限制与缺口

- **预发布判断**：GitHub releases.atom 本身不带 prerelease 标记，无法在不加密钥、不加请求的前提下从 API 拿准确标记。按 tag 的语义化版本预发布段（`-rc/-beta/-canary/-alpha` 等）启发式判断，默认关闭时预发布只记录不推。极端情况（如 `v1.2.3-hotfix` 会被当作预发布跳过）存在误判可能。
- **静音语义**：静音期间出现的新条目会照常记为已见，解除静音后不再补推这些条目。
- **推送失败不重试**：条目先记已见再推送；推送本身失败（接口/渠道挂了）不会在下一轮补发，换取严格的绝不重复推。
- **cron 扫掠路径**：`*/5` scheduled → `runFollowingSweep` 的运行时路径未在本地触发（dev 无 cron trigger）；单关注检查逻辑已全量实测，扫掠循环与 30 分钟错峰为同一套已验证代码。上线后第一次真实 cron 运行值得看一眼日志。
- **线上实发验证**：按简报要求未动生产，需 Roye 在生产加一个真实关注并等新内容出现后确认。
- 本地测试配套（不入库）：`/tmp/follow-test-server.py`（可控 mock feed + webhook 接收器）；`.env`/`.dev.vars`/`wrangler.jsonc` 均为 gitignore 的本地文件。

DONE
