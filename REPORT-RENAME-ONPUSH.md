# REPORT-RENAME-ONPUSH

## 范围

- 基底：`origin/main` @ `95164c1`（Merge PR #3），分支 `feat/rename-onpush-no-admin`，PR：https://github.com/oxisii/onpush/pull/5
- 改动：品牌 EdgePush → OnPush（包名、UI、文案、README、Dockerfile、版本号 0.3.0）；去掉 `/admin` 前缀，控制台路由改为 `/endpoints`、`/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations`（路由组 `app/(console)`）；根路径 `/` 改为控制台入口；`/admin`、`/moe` 旧地址 301 到新路径
- 发版：`package.json` version `0.3.0`

## 未改（按 Roye 2026-12-10 决定）

- 仓库改名 `oxisii/edgepush` → `oxisii/onpush` 已由协调员完成，本分支只改代码文档里的仓库地址
- Worker 名 / D1 库名保持 `edgepush`（`wrangler.example.jsonc`、`package.json` 的 `db:migrate-local`、Dockerfile 启动脚本均未动）
- 域名 `push.outtw.com`、GitHub OAuth 回调、D1 id、account_id 均未动
- Opush 兼容层未改名：`lib/opush.ts` 的 opush 标识、`/api/opush/:key`、`app/[key]/[title]/[body]/route.ts`、`[OPUSH]` 日志；仅把其中面向用户的默认推送标题 `EdgePush 通知` 改为 `OnPush 通知`
- `lib/channels/test-payload.ts` webhook 测试体 `source: "edgepush"` 机器字段未改
- `REPORT-UI-SMSINBOX.md` 历史报告未改；`beilunyang/moepush` 致谢保留；README 中第三方链接 `edgenux/weixin-webhook-worker` 保留（非本仓库）
- 未写任何“原 EdgePush”过渡文案，未新增注释/TODO
- `scripts/deploy.ts` / `.github/workflows/deploy.yml` 的陈旧默认值 `moepush` 改为 `edgepush`（与生产一致）；**机密 `PROJECT_NAME` / `D1_DATABASE_NAME` 的值不可见，未核实，须由协调员在部署前于 GitHub Settings → Secrets and variables → Actions 核对，部署当天以机密值为准**

## 验证结果（逐项）

- `pnpm install --frozen-lockfile`：通过
- `npx tsc --noEmit`：通过（0 错误）
- `pnpm build`：通过；路由表出现 `/endpoints`、`/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations`、`/status`、`/login`、`/register`，无 `/admin`
- `pnpm lint`：通过（1 个既有警告 `lib/db/schema/endpoint-groups.ts` 未用 eslint-disable，与本次改动无关）
- 本地实测（`pnpm dev`，本地 D1 `edgepush` 已迁移，测试账号登录态 + 未登录态分别测）：
  - 未登录：`/` → 302 `/login`；`/endpoints` 等控制台路由 → 307 `/login?callbackUrl=...`；`/login`、`/register` → 200
  - 已登录：`/` → 302 `/endpoints`；`/endpoints`、`/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations`、`/status` 逐个 200；`/login`、`/register` → 307 `/endpoints`
  - 旧地址：`/admin`、`/admin/endpoints` → 301 `/endpoints`；`/admin/channels` → 301 `/channels`；`/admin/monitors/heartbeats` → 301 `/monitors/heartbeats`；`/moe` → 301 `/endpoints`；`/moe/channels` → 301 `/channels`；`/moe/monitors/heartbeats` → 301 `/monitors/heartbeats`（均直接到新路径，不经过 `/admin`）
  - 推送地址回归：`POST /api/push/:id`、`GET /:key/:title/:body`、`POST /api/opush/:key`、`GET /hb/:id` 路由均可达，未知 id 返回处理器 JSON 404（`接口不存在`），行为与改前一致
  - 登录回调目标代码核对：`github-button.tsx` → `/endpoints`，`login-form.tsx` 默认 callbackUrl → `/endpoints`，`register-form.tsx` → `/endpoints`
  - 页面 HTML 实测：`/login`、`/endpoints`、`/status` 渲染均为 `OnPush`（含 `onpush-sidebar` localStorage key），无 `EdgePush`
- 全仓 grep `EdgePush|edgepush|edgenux|moepush`（排除 `node_modules`、`pnpm-lock.yaml`、`REPORT-UI-SMSINBOX.md`）：剩余均为有意保留项（Worker/D1 名 `edgepush`、`source: "edgepush"` 机器字段、MoePush 致谢、第三方 `edgenux/weixin-webhook-worker` 链接、middleware 中 `/moe`、`/admin` 的 301 matcher）
- grep 小写 `opush`：只出现在 Opush 兼容层（`lib/opush.ts`、`/api/opush/:key`、`app/[key]/[title]/[body]/route.ts`），未被误改

## 未做的事

- 未合 main、未部署、未动生产数据、未新建 D1 库、未改 Worker/D1 名、未换域名
- 仓库改名已由协调员完成；机密 `PROJECT_NAME` / `D1_DATABASE_NAME` 须部署前在 GitHub Settings 核对
- 本地预览（OpenNext preview）下 middleware 隔离环境无法解析会话 cookie，已登录分支改在本地 `next dev`（带 Cloudflare bindings）下实测通过

## 第 2 轮追加（同分支、同 PR #5）

- rebase：`git rebase origin/main` 到 `e5a8c8c`（Merge PR #4）。`53d25dd` 因与 `cf8ab31` 内容完全相同被判定为 previously applied 空提交自动丢弃（`git rebase --skip` 等价结果）；`git diff origin/main --stat` 中已无 `workers/index.ts`，5 分钟 cron 里 `runMinuteSweep` 兜底调用及既有注释原样保留（来自 main 的 `cf8ab31`）
- 头像移到侧栏底部（仅 PC 端 lg+）：`components/shell/app-shell.tsx` 顶栏 `UserNav` 外层加 `lg:hidden`（移动端顶栏头像不变），侧栏 `</nav>` 后加 `shell-user hidden lg:block` 的 `UserNav variant="sidebar"`；`app/globals.css` 新增 `.shell-user` 基础样式与折叠态（`html[data-sidebar="collapsed"]`）下隐藏用户名、按钮居中。移动端抽屉（同一 aside）不新增头像，结构与改前一致。菜单/登出行为未动（同一 `UserNav` 组件）
- 用户可见文案「渠道」→「通知渠道」清单（13 文件）：`components/shell/nav.ts` 导航 label；`app/(console)/channels/page.tsx` 页标题；`app/layout.tsx` metadata description；`components/channel-dialog.tsx`（toast 已更新/已创建、对话框标题与描述、名称 placeholder、类型 placeholder）；`components/channel-table.tsx`（禁用 toast、搜索 placeholder、空状态、无匹配行、删除确认）；`components/channel-form/weixin-fields.tsx`（3 条 toast）；`components/endpoint-dialog.tsx`（渠道 label、2 处 placeholder）；`components/endpoint-table.tsx`（空状态描述、表头）；`lib/channels/test-payload.ts` 测试推送文案；`lib/channels/cloudmail-webhook.ts` 示例文案；`lib/db/schema/endpoints.ts` 校验错误文案
- 刻意保留：代码标识符（`channelId`/`channels` 等）、路由 `/channels`、API `/api/channels`、D1 表名、`source: "edgepush"` 机器字段、全部代码注释（`app/api/channels/*`、`channel-form/index.tsx`、`lib/channels/index.ts` 中的「渠道」注释）
- 验证结果（第 1 轮验证全部重跑）：
  - `npx tsc --noEmit`：通过（0 错误）
  - `pnpm build`：通过；路由表无 `/admin`、`/moe`
  - `pnpm lint`：通过（仍只有既有 1 个无关警告）
  - 未登录（`next dev` port 3100，临时随机 `AUTH_SECRET` 写入 `.env.local` 验证，验证后已清空回 0 字节）：`/` → 302 `/login`；`/endpoints`、`/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations` → 307 `/login?callbackUrl=...`；`/login`、`/register`、`/status` → 200；`/admin`、`/admin/endpoints` → 301 `/endpoints`，`/admin/channels` → 301 `/channels`，`/moe` → 301 `/endpoints`，`/moe/channels` → 301 `/channels`（不经过 `/admin`）；`POST /api/push/:id`、`GET /:key/:title/:body`、`GET /hb/:id` 未知 id 均返回处理器 JSON 404（`接口不存在`）
  - 已登录（注册测试账号 `r2tester` 取 session cookie）：`/` → 302 `/endpoints`；`/endpoints`、`/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations`、`/status` 逐个 200；`/login`、`/register` → 307 `/endpoints`
  - 头像 HTML 检查（已登录 `/channels`）：侧栏 `</nav>` 后 `shell-user hidden lg:block` 内含头像 + 用户名 markup；顶栏头像仅存在于 `shrink-0 lg:hidden` 包裹中（lg+ 由 CSS 隐藏，移动端顶栏头像保留）；移动端抽屉无新增头像
  - 文案 HTML 检查：`/channels`、`/endpoints`、`/monitors`、`/schedules`、`/integrations`、`/status` 渲染 HTML 均含「通知渠道」（侧栏导航等），无单独「渠道」二字，无 `EdgePush`，含 `OnPush`；`/api/channels` 返回 200
  - `workers/index.ts` 5 分钟 cron 中 `runMinuteSweep` 兜底仍在
- 未合 main、未部署；未动 `feat/opush-phase1`；机密 `PROJECT_NAME` / `D1_DATABASE_NAME` 仍未核实，留待部署前核对

DONE
