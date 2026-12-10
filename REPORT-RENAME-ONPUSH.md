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

DONE
