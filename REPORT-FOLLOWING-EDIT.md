# OnPush 追踪编辑功能报告

分支 `feat/following-edit`（基底 `4a30513`，派活时最新 origin/main，简报 sha256 `13f6fe4f…` 追加六条已全部实现）。提交 `9a68d43` 已推远端分支并合 main，Actions Deploy 成功（run `48720262985`，2m15s）。

## 实现

### 1. 每行设置面板（追加第 1 条 + 简报改动 1–2）

- 列表每行加「设置」按钮，打开该条目自己的设置面板：`following-manager.tsx` 的弹窗改为新建/编辑两用，编辑模式预填名称、类型、源、通道、推送开关、含预发布；标题「追踪设置」、提交「保存」，新建仍是「新建追踪」/「创建」。
- 名称字段为共用表单新增（新建可留空自动取名，编辑必填非空，`min(1)` 校验）。
- 可改项齐全：名称、通道（1..N，至少一个）、推送开关、含预发布（仅 GitHub）、源（类型 + 标识 + RSSHub 目标）。
- 最新条目（标题 + 链接 + 时间）在设置面板里展示（追加第 4 条）；时间取自 `following_items` 最近一条（`coalesce(published_at, seen_at)` 倒序取 1），不新增 D1 列、不新增迁移。

### 2. PATCH 扩展与改源重置（简报改动 3–4）

- `PATCH /api/followings/[id]` 接受 `type` / `source` / `rsshubTarget`，与新建共用 `lib/following/source.ts` 的 `computeFollowingSource`（校验完全一致：GitHub 仓库格式、RSS 地址、RSSHub 目标标识、实例未配时目标不可选）。
- 源变化判定按存储字段（`sourceUrl` + `rsshubTarget` + `rsshubIdentifier`）比较；只改写法指向同一源视为没变，绝不碰已见记录。
- 源变化时：先拉新源（失败明示、不落库），成功后删 `following_items` 该关注全部已见记录 → 按创建逻辑重记现状（只记不推）→ `status=active`、`consecutiveFailures=0`、`lastError=null`，同时清掉旧源的 `etag`/`lastModified`（属旧源，必须作废），并更新 `latestItemTitle/Url` 与 `lastCheckedAt`。
- 不新增 D1 迁移（`following_items` 已有表，删行即可）。

### 3. 列表精简（追加第 2、3、4 条）

- 删「源」列、「最新条目」列（桌面表格列与移动端名称下方次要行一并删），列表最终只留：名称、类型、通道、上次检查、状态、推送开关、操作。
- `typeLabel` 改为平台显示：github→GitHub、rsshub+telegram→Telegram、rsshub+x→X、rsshub+youtube→YouTube、rss→RSS；桌面端类型列与移动端次要行走同一函数。
- 新建/编辑表单里的目标选择项文案不动（GitHub 新版本 / RSS/Atom 订阅 / Telegram 频道 / X 用户 / YouTube 频道）。

### 4. RSSHub 配置改仓库机密注入（追加第 5 条）

- 新增 `lib/following/rsshub-config.ts`：只读 `env.RSSHUB_BASE_URL` / `env.RSSHUB_ACCESS_KEY`（`env.d.ts` 补类型）；拉取、健康检查、创建/改源校验、巡检全部走注入配置，不再读 D1。
- `app/api/followings/rsshub-settings/`（GET/PUT/DELETE 与 test）整体删除；新增 `POST /api/followings/rsshub-test` 用注入配置测 `/healthz`，无请求体、不回传密钥或带密钥地址。
- 追踪页 RSSHub 区只留一行最小状态「已配置 / 未配置」+ 测试连接按钮；未配置时按钮禁用，提示在仓库机密里添加 `RSSHUB_BASE_URL`（可选 `RSSHUB_ACCESS_KEY`）并部署。三个 RSSHub 目标在未配置时禁用（表单与后端双重拦截）。
- 部署链路：`scripts/deploy.ts` 在机密存在时把 `RSSHUB_BASE_URL` / `RSSHUB_ACCESS_KEY` 一并写入 `wrangler secret bulk`（不存在则跳过，不影响部署）；`.github/workflows/deploy.yml` 传入 `secrets.RSSHUB_BASE_URL` / `secrets.RSSHUB_ACCESS_KEY`（非必填，未配置不报错）。本地开发 `.dev.vars` 喂这两个变量（`.dev.vars.example` 已加注释示例）。
- D1 旧 `rsshub_settings` 行：代码不再读，表与数据留置不动（schema 注释标注遗留，是否清理由 Roye 定）。仓库机密由 Roye 自己在 GitHub 仓库里添加，本线未索要、未见到任何地址与密钥；她加好机密前的窗口期 RSSHub 目标显示未配置属预期，下一次部署注入后即恢复。

### 5. 实例地址归一化（追加第 6 条）

- 共用归一化函数 `normalizeRsshubBaseUrl`：去首尾空格、去尾部多余斜杠、无协议头补 `https://`、非 http/https 拒绝；`buildRsshubUrl` 内部走它，保证 base 与路由之间只有一个斜杠，密钥 URL 编码追加 `?key=`/`&key=`。拉取（`run.ts` 出站）、健康检查（`testRsshubInstance`）、env 注入读取（`readRsshubConfig`）都经它。接口与日志不返回、不打印密钥原文与带密钥的完整地址。

## 验收结果

- `tsc --noEmit`：0 错误。
- `next build`：通过（`/following` 6.78 kB / 159 kB First Load）。
- vitest 全量：8 个文件 128 用例全部通过（含新增 `tests/following-edit.test.ts`：注入读取归一化、共用拼接单斜杠、GitHub/RSSHub/RSS 源校验与新建一致、未配置拒绝）。
- 本地 dev + 本地 D1 + 可控 mock（opennextjs-cloudflare preview + 本地 D1 18 个迁移 + 本地 mock feed/RSSHub/webhook 接收器）实测：
  - 编辑名字 / 通道 / 推送开关：PATCH 生效，返回体与库内一致；
  - 源没变（同源重提交）：已见记录 2 条原样保留，不碰；
  - feed A 新增 A3 后手动检查：`newItems=1, pushed=1`，mock webhook 只收到 A3，A1/A2 不重复推；
  - 改源 A→B：已见记录清空并重记为 B1/B2，状态 active、无错误；B feed 新增 B3 后检查只推 B3，B1/B2 不重复推；
  - 改源校验失败：GitHub 非法输入 400「请输入有效的 GitHub 仓库…」、404 feed 400「订阅源不存在（404）」，库与已见记录不动；
  - RSSHub：注入配置下 `rsshub-test` 返回连接成功；创建 telegram 目标存的是路由路径（不存完整地址），telegram→x 改目标后已见记录重置为 x-1；未注入时（第一轮 preview）`rsshub-test` 返回未配置提示、创建 RSSHub 目标 400 明示拒绝。
  - 本地 preview 的一个环境怪癖（与本改动无关）：middleware 在 preview 下解不了会话（`/following` 307、`/api/channels` 401），接口层鉴权正常，测试通过直插本地 D1 的通道绕过；线上 middleware 行为正常（见下）。
  - 移动宽度设置面板：结构级验证——弹窗容器 `kumo-dialog-content` 自带 `overflow-y-auto`、`max-height` 含 safe-area、移动宽度 `w-[calc(100%-1.5rem)]`，通道选择网格 `<640px` 单列；与既往多轮移动端实测过的弹窗同一容器。本环境无浏览器，未做真实视口截图实测。
- 线上复验（`push.outtw.com`，部署 run `48720262985` 成功后）：`/login` 200、`/status` 200、`/following` 307 跳 `/login?callbackUrl=%2Ffollowing`；`POST /api/followings/rsshub-test` 未登录 401（新路由已上线）；旧 `/api/followings/rsshub-settings` 未登录 401（路由已删，落到动态 `[id]` 路由的鉴权）。

## 遗留事项

- CMCC 完成通知未由本线发出：本线没有生产 CMCC 凭据（无 Roye 会话、无推送接口 key、无 CMCC key），也不向她索要；按简报「只用真实文案发一次」的口径，请主助手或 Roye 侧发送：「OnPush 追踪编辑功能已上线：每条追踪可改名称/源/通道/开关，改源自动重置已见记录只推新内容；RSSHub 实例改由仓库机密 RSSHUB_BASE_URL（可选 RSSHUB_ACCESS_KEY）注入，请在 GitHub 仓库机密里添加并重新部署后即恢复 Telegram/X/YouTube 追踪」。
- Roye 需自己在 GitHub 仓库机密里添加 `RSSHUB_BASE_URL`（实例配了 ACCESS_KEY 时再加 `RSSHUB_ACCESS_KEY`）；加好前的窗口期 RSSHub 目标显示未配置是正常状态，下一次部署注入后自动恢复，无需改代码。
- D1 旧 `rsshub_settings` 表与数据留置，是否清理等 Roye 定。

DONE
