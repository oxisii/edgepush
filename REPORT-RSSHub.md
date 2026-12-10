# OnPush 追踪接 RSSHub 线报告

分支 `feat/following-rsshub`，基底 `origin/main`（5e5a2cd），工作树 `/data/workspace/onpush-rsshub`。按简报范围实现：追踪页新增 RSSHub 设置与 Telegram / X / YouTube 三个目标，GitHub 与 RSS 关注逻辑未改动。

## 实现

### 数据模型（迁移 `0017_oval_pepper_potts.sql`）

- 新表 `rsshub_settings`：每用户一行，`user_id` 主键、`base_url`、`access_key`（可空）。密钥只落这一张表，任何接口只返回 `configured / baseUrl / hasAccessKey`，不回传原文。
- `followings` 新增 `rsshub_target`（telegram/x/youtube）、`rsshub_identifier` 两列；`type` 枚举新增 `rsshub`。rsshub 关注的 `source_url` 只存路由路径（如 `/telegram/channel/durov`），不存拼好的完整地址。

### 路由拼接（`lib/following/rsshub.ts`）

- Telegram：`@name` 或 `name`（5-32 位字母/数字/下划线）→ `/telegram/channel/:username`。
- X：`@id` 或 `id`（1-15 位）→ `/twitter/user/:id`。
- YouTube 按输入形态分流：`@handle`/用户名/含 `@` 或 `/user/` 的链接 → `/youtube/user/:username`；UC 开头 24 位频道 ID（或 `/channel/UC...`、`feeds/videos.xml?channel_id=` 链接）→ `/youtube/channel/:id`；`/c/slug` 链接 → `/youtube/c/:slug`。UC 开头但不是 24 位会报错明示，不会误走 `/youtube/user`。选不出路由时抛带明示的错误。
- 拉取地址 = `<base><路由>`，已配密钥追加 `?key=`（已有查询参数用 `&key=`，密钥做 URL 编码）。测试连接走 `GET <base>/healthz` 并带密钥。

### API

- `GET/PUT/DELETE /api/followings/rsshub-settings`：查（掩码）/保存/清除实例设置；`POST /api/followings/rsshub-settings/test`：测试连接（可用临时参数或已保存设置）。返回均不含密钥。
- `POST /api/followings`：`type=rsshub` + `rsshubTarget` + `source`（名字或 ID）。未配实例时返回 400「请先在追踪页配置 RSSHub 实例地址」；标识无效返回 400 明示；创建时用现场拼出的地址（带密钥）拉一次校验并记录现状不推送。
- `lib/following/run.ts`：rsshub 关注检查时按当前实例现场拼 URL（带密钥拉取、不带密钥进推送内容）；未配实例时错误落 `lastError`。RSSHub 返回的 403/404 等错误照常落成关注上的可读状态（403 有专门文案），复用现有去重/30 分钟节流/5 次失败暂停/404-410 失效逻辑。

### 页面（`/following`）

- 顶部「RSSHub 设置」区：实例地址 + 密钥密码框（留空保留已有密钥）+ 保存 + 测试连接 + 状态提示。
- 新建追踪对话框新增 Telegram 频道 / X 用户 / YouTube 频道三个选项；未配置实例时三个选项禁用并在下方提示先配实例。GitHub 与 RSS 选项行为不变。

## 验收结果

- `tsc --noEmit`：0 错误。`pnpm build`：通过（新路由 `/api/followings/rsshub-settings`、`/test` 正常生成）。`pnpm vitest run`：94 个测试全部通过（新增 `tests/rsshub.test.ts` 16 个：三目标路由、YouTube 形态分流、UC 非法报错、key 拼接与编码、base URL 规范化）。
- 迁移：`wrangler d1 migrations apply edgepush --local --persist-to /tmp/fresh-d1-rsshub`（全新本地 D1）0000–0017 全量应用通过，`rsshub_settings` 表与 `followings.rsshub_target/rsshub_identifier` 列就位。
- 本地 dev（next dev --turbopack，port 3200）+ 本地 D1 + 本地 mock RSSHub（127.0.0.1:4891，要求带 key）实测：
  1. 未配实例时创建立即 400 提示先配实例；设置接口返回 `configured:false`。
  2. 保存实例 + 密钥后测试连接成功（mock `/healthz?key=…` 返回 200）。
  3. 三个目标各建一个关注（外加 `@handle` 与 `/c/` 链接两个 YouTube）：路由全部拼对（`/telegram/channel/durov`、`/twitter/user/elonmusk`、`/youtube/channel/UC…24位`、`/youtube/user/Google`、`/youtube/c/SomeCustom`），创建即拉取成功、现状 2 条记为已见不推送。
  4. 手动触发检查：mock 请求日志确认每条路由都带上了 `?key=密钥`。
  5. 无效标识（`not a handle!!`、`ab`、`UCabc`）均 400 并明示原因；不存在的路由（notfound）返回 400「路由不存在或该内容不可订阅」。
  6. 删除实例设置后跑已有关注：`lastError` 落「未配置 RSSHub 实例…」，状态保持可读。
  7. 密钥不泄漏：`GET /api/followings`、`GET /api/followings/rsshub-settings`、设置接口返回、dev server 日志中均无密钥原文（grep 0 次）。
  8. 原有行为不变：`type=rss` 关注用普通 feed 地址正常创建；GitHub 路径未改动（单测覆盖）。

## 已知限制

- X 部分路由只含 7 天内推文；Telegram 部分涉及色情/版权/政治的频道订不了；YouTube 实例未配 `YOUTUBE_KEY` 时 Shorts 相关参数不生效（走 youtubei.js 兜底）。
- 未做：通用参数（filter、limit、mode=fulltext）、YouTube 官方 `feeds/videos.xml` 订阅、RSSHub 的 GitHub 路由（按 2026-12-11 决定不动 GitHub 追踪）。

## 缺口

- 线上实发验证需要 Roye 自己部署 RSSHub 并在追踪页配上实例地址与密钥后再试；本线未做线上实发（本地 mock 已覆盖路由拼接、密钥携带与错误处理）。

DONE
