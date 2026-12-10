# 移动端列表优化追加项（第二轮）

分支 `fix/mobile-lists-append`，工作树 `/data/workspace/onpush-mobile-lists-append`，基底 `origin/main` `2448538`。上一轮的移动端收敛与「复制接口链接」未重做。

## 追加 1 接口表列宽与徽章区

`components/endpoint-table.tsx`

- 表格改 `table-fixed`：名称列固定 `sm:w-[12rem] lg:w-[15rem]`，超长名称截断且不挤占其他列；状态列固定 `88px`，`align-middle` 纵向居中，各行状态徽章对齐；操作列 `56/80px`。
- 通知渠道列展示全部徽章（`ChannelBadges`），不再限三到五个；徽章区 `min-h-[2.875rem]`（两行，每行 20px + 间距 6px），徽章 `whitespace-nowrap` 只在预留空间内换行，行高不随徽章数量变化。
- 移动端沿用上一轮收敛排布：状态徽章在名称行右侧（`shrink-0`，不被长名称挤成竖排），次要行由「N 个渠道」改为展示全部渠道徽章。
- 640–1023 段把名称列收窄到 12rem，让 6 个徽章仍落在两行内。

## 追加 2 接口设置弹窗

`components/endpoint-dialog.tsx`

- 弹窗 `sm:max-w-[860px]`、`sm:max-h-[calc(100dvh-1rem)]`，比原来更宽更高。
- 去掉内层 `max-h-[min(60dvh,calc(80vh-160px))] overflow-y-auto` 的独立滚动区，只剩弹窗自身一个滚动区；模板卡随内容展开。

## 追加 3 时间统一新加坡时间到分

`lib/utils.ts`、`components/channel-table.tsx`

- `formatDate` 改为 `Intl.DateTimeFormat` + `timeZone: "Asia/Singapore"` + `hourCycle: "h23"`，按 `YYYY-MM-DD HH:MM` 输出（无秒毫秒、无时区后缀）。
- 通知渠道表创建时间改用 `formatDate`；监控、心跳、定时推送、状态页、MCP 密钥本就用 `formatDate`，随之一起变为新加坡时间。接口表当前没有创建时间列，未新增列。
- 核对过其他直接输出时间的位置，除通知渠道表外没有裸 ISO 输出。

## 追加 4 MCP 密钥页

`lib/db/schema/mcp-keys.ts`、`drizzle/0015_mcp_keys_key_value.sql`、`lib/mcp/keys.ts`、`app/api/mcp-keys/**`、`app/(console)/mcp-keys/*`

- 迁移 0015：`mcp_keys` 重建为 `key_value` 可空 + `key_hash` 可空，新增 `mcp_keys_key_value_idx`；旧行 `key_value` 置 NULL、`key_hash` 原样保留（生成的 SQL 原先会 SELECT 不存在的 `key_value`，已改为写 NULL）。
- 新密钥把原始密钥（`opm_…`）直接写入 `key_value`，不再算哈希、`key_hash` 写 NULL；校验先按 `key_value` 直比，未命中再按 SHA-256 比 `key_hash`（兼容旧行）。
- 列表接口只返回 `hasKeyValue`，不返回原始密钥；新增 `GET /api/mcp-keys/[id]/reveal`（鉴权后按 id 取回原文，旧行 409）与 `POST /api/mcp-keys/[id]/regenerate`。
- 列表去掉「密钥」列；操作列改为 ⋯ 菜单：复制密钥、修改名字、修改权限、重新生成密钥、删除。复制在指针按下时预取密钥、点击时同步写剪贴板（避免 await 后丢用户激活），成功后 toast「密钥已复制」。旧行复制项置灰并注明「旧密钥无法查看原文」。
- 修改名字 / 修改权限走已有 `PATCH /api/mcp-keys/[id]`；重新生成后旧密钥立即失效，新密钥弹窗展示一次、之后仍可在菜单复制。
- 上一轮的移动端收敛保留：启停开关在名称行（移动端），权限/状态 `sm` 起、创建时间 `lg` 起显示。

## 追加 5 全局提醒

`components/ui/toast.tsx`

- Viewport 改 `bottom-0 right-0`，移动端留安全区 `pb-[max(1rem,env(safe-area-inset-bottom,0px))]`，`sm` 起落到 `bottom-4 right-4`、宽 `min(380px,100vw-2rem)`。
- destructive 改实心红底 + 白字（`bg-destructive text-destructive-foreground`），default 用实心面底 `bg-kumo-base`；关闭按钮在红底上改白色系。
- 进出动画改 `slide-in-from-bottom-full` / `slide-out-to-right-full`，去掉顶部滑入。

## 追加 6 折叠态 Logo

`app/globals.css`、`components/brand/logo.tsx`

- 折叠态标记 30px → 24px，与悬浮展开图标同尺寸（`.brand-expand` 同步 24px），64px 图标轨内原地互换无位移；展开态 30px 标记 + 18px 字标不变；移动端抽屉沿用展开态尺寸。

## 追加 7 监控与心跳改名

`components/shell/nav.ts`、`app/(console)/monitors/page.tsx`

- 侧栏入口「监控」→「健康检查」，「心跳」→「心跳监控」，分组「监控」不变。
- 健康检查页标题改「健康检查」，描述改「网站 / TCP / DNS / 多步 API 主动巡检，故障确认后推送一次，恢复再推一次」，去掉心跳说明与句号；心跳子页标题原就是「心跳监控」，未动；页内「心跳监控 →」已是全名。
- 条目级「新建监控」「确认删除监控」「新建心跳」等未改。

## 验收

- `npx tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建 `✓ Compiled successfully`、`✓ Generating static pages (22/22)`，退出码 0。
- 迁移 0015：全新本地 D1（`--persist-to /tmp/d1-fresh`）0000–0015 全部应用成功；`mcp_keys` 为 `key_value`/`key_hash` 双可空 + 三个索引。旧库（0014）升级 0015 后旧行 `key_value` NULL、`key_hash` 保留。
- 旧密钥兼容：本地插入 `key_hash` 行模拟旧 Grok Bot，`POST /mcp` 带该原始密钥 200；错误密钥 401。
- 新密钥链路：明文密钥 `POST /mcp` 200；重新生成后旧密钥 401、新密钥 200。
- 本地 dev（:3102，本地 D1，Playwright，日志 `shots/verify.log`、`shots/verify-mcp.log`，截图 `shots/`）：
  - 接口表 390 浅色/深色：三行行高均 91px，徽章区均 46px（两行），所有渠道徽章可见，`document.scrollWidth = 390`，无横向滚动容器。
  - 接口表 1280：名称列 240px、状态列 88px（徽章中心与行中心偏差 1px）、渠道列徽章块 46px、三行均 67px；6 个渠道的临时数据下 1280 一行放下、768 两行放下、390 两行放下，行高均不变（67/67、91）。
  - 长名称（33 字）在 390/768/1280 均截断为「…」，状态徽章仍单行内联。
  - 接口设置弹窗：390 为 366×820、1280 为 860×679，两者内部可滚动元素均为 0，只有弹窗自身滚动；`接口设置 / 消息模版 / 高级设置 / 启用 / 查看示例 / 测试推送 / 取消 / 提交` 均在。
  - 时间：通知渠道显示 `2026-12-10 23:27`（库中 `15:27Z`，UTC+8），匹配 `YYYY-MM-DD HH:MM`。
  - MCP 密钥：无「密钥」列；⋯ 菜单五项齐全；旧行复制置灰并注明旧密钥无法查看原文；新建后复制得到 `opm_…`（44 字符）与创建弹窗一致，toast「密钥已复制」；改名、改权限、重新生成（新密钥与旧不同）、删除均生效；列表接口响应不含 `opm_`。
  - 全局提醒：390 位于底部（rect 16,774,374,828 / 视口 844）、宽满；1280 位于右下（884,830,1264,884 / 1280×900，边距 16px）；浅色 default 实心白底，destructive 实心 `oklch(0.637 0.237 25.331)` + 白字，深色同构。
  - 折叠态 Logo 24×24、图标轨 64px，悬浮展开图标 24×24 原地互换；展开态 30px + 18px 字标；移动端抽屉 30px。
  - 侧栏为「健康检查」「心跳监控」，健康检查页标题「健康检查」。

## 上线与线上复验

- PR #27 合 main（merge `432f90b`），Deploy run `48589686697` success（2m17s）。
- 同一 run 的 `scripts/deploy.ts` 里 `d1 migrations apply edgepush --remote` 先应用 `0015_mcp_keys_key_value.sql`（日志「Migrations to be applied: 0015 … ✅」），再部署 Worker。
- `https://push.outtw.com`：`/` 302 → `/login`、`/login` 200、`/status` 200、`/endpoints` 307 → `/login?callbackUrl=%2Fendpoints`（鉴权行为未变）。
- 线上 CSS `/_next/static/css/e23e9fd6530d4c23.css` 与本地最终提交构建产物 md5 一致（`abfa623c9bd07b73fb0a094ec739ad0b`），其中含 `.min-h-[2.875rem]`、`.max-w-[860px]`、`.w-[88px]`、`.w-[12rem]`、`.bottom-4`、`.slide-in-from-bottom-full`、`table-fixed`。
- 新路由已上线并鉴权：未登录访问 `GET /api/mcp-keys/x/reveal`、`POST /api/mcp-keys/x/regenerate`、`GET /api/mcp-keys` 均 401；`POST /mcp` 带错误密钥 401。
- 鉴权后的页面（接口表、弹窗、MCP 菜单、侧栏、折叠 Logo）以本地 dev 验收为准；本机无生产账号会话，未在线上截图。

## 说明

- 6 渠道与长名称是用本地 D1 临时数据验证，验完已删除/还原，演示数据回到 3 渠道。
- 截图与 Playwright 脚本未入库（`shots/` 未跟踪，脚本在 `/data/workspace/subpanel-notification-matrix-fix/verify-*.mjs`）。
- `.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.env.local`、`.next/`、`pnpm-workspace.yaml`（pnpm 构建时自动生成）都在忽略或工作树内，未入库；生产数据未触碰。
- 新密钥此后在 D1 中以明文存在（Roye 2026-12-10 明确），未再改回哈希。
- 「推一次 CMCC」未做：本机没有 Roye 的生产推送地址与 `CMCC_API_KEY`（`env` 无相关变量），发出去会到真机，属红线，未编造凭据试发。

DONE
