# REPORT: OnPush 接口与接口组合并

分支 `feat/endpoint-merge`，基底 `origin/main` `ba68269`（开工时 fetch 确认 main 未动，无需 rebase）。上一会话未提交改动（迁移 0013、schema、API 路由、UI、lib/push.ts 多渠道重构）全部保留，本会话在其上补完接口组 UI 删除与降级设计。

## 数据模型与迁移

- 新增关联表 `endpoint_channels`（`endpoint_id` + `channel_id` 复合主键，双外键 cascade），迁移 `drizzle/0014_classy_warstar.sql`。
- 不删表不删列：`endpoints.channelId` 与 `endpoint_groups`、`endpoint_to_group` 原样保留。
- 回填：每个现有接口按原 `channelId` 生成一行关联；每个有成员的接口组转成一个接口（渠道 = 成员渠道并集，`channelId` 取最新成员的渠道），关联表回填组内成员渠道的并集。
- `GET /api/endpoints` 返回 `channels` 数组，同时保留 `channelId` = 首个渠道做过渡兼容。

## 模板取舍说明（迁移回填实测）

本地 D1 样本组的 2 个成员模板不一致（1 组）：
- `ep-single` rule：`{"method":"POST","body":"${body.msg}"}`
- `ep-member2` rule：`{"method":"POST","body":"【乙】${body.msg}"}`

出现次数 1:1 打平，按迁移 SQL 的 `ORDER BY n DESC, rule LIMIT 1` 取字母序靠前者，即 `ep-single` 的 `{"method":"POST","body":"${body.msg}"}`。

## API

- `POST /api/endpoints` 接受 `channelIds` 数组（去重，至少 1 个；`channelId` 旧字段仍可用），首渠道写入 `endpoints.channelId`，其余写关联表。
- `PATCH /api/endpoints/:id` 接受 `channelIds`（整体替换关联），`rule`、`name`、`status` 更新保留。
- `POST /api/push/:id`：一条模板发给该接口全部渠道，逐渠道 try/catch，响应含 `total/successCount/failedCount/details` 汇总；全部成功时响应体保持 `{"message":"推送成功"}` 不变。
- `POST /api/push-group/:id` 与 `/api/endpoint-groups/*` 保留为别名：组 id 解析到合并后的接口，走同一发送路径；找不到合并接口时回落旧组逻辑，现有调用方与 MCP v1 线不断。

## 降级设计（2026-12-10 20:35 补充要求）

实现于 `lib/message-normalize.ts`，接入点在 `lib/push.ts` 的 `sendToChannel` 调 `sendChannelMessage` 之前，共用一层归一化：

- 能力声明以各渠道自身 `config.templates`（`MessageTemplate` / `TemplateField`）为准，发送路径无逐渠道硬编码清单。渠道类型未注册时原样透传（不改变现有行为）。
- 快路径：消息与目标渠道某模板完全匹配（类型标记一致且所有字段被模板覆盖）时原样透传，单渠道接口行为不变。
- 消息类型（`msgtype` / `msg_type` / `parse_mode` 的 hidden 字段声明）不支持时，回落到 `type === "text"` 的模板（无则首个），回落时类型标记写 `text`（或省略，如 Telegram 纯文本不设 `parse_mode`）。
- markdown 降级：目标渠道只支持纯文本时剥掉格式（代码块、加粗、斜体、删除线、标题、引用、图片、链接转 `文本 (URL)`、列表归一）。
- `title` 等字段目标渠道不支持时并入正文，不直接丢弃；目标渠道支持 title 时保留为独立字段。
- 底线：每个渠道至少收到可读纯文本正文（富文本/数组内容递归取文本拼接）。
- 一个渠道失败不拖垮其他渠道：`Promise.allSettled` 逐渠道汇总，失败渠道记入 `details`，部分成功返回 `x/y 个渠道推送成功，失败：原因`。

## 界面

- `/endpoints` 列表只留摘要列：名称、渠道徽章（每渠道一个）、状态、操作（测试、设置、删除）。消息模板全文与逐接口设置不在列表渲染（模板数据仍随 RSC 数据下发给设置对话框用，可见 DOM 无模板全文，实测验证）。
- 新建/编辑统一在接口设置对话框：名称、渠道多选（1..N）、消息类型与模板编辑器 + 高级设置、状态开关、查看示例、测试推送。列表菜单"编辑"改为"设置"。
- 删除接口组 UI：`components/endpoints-tabs.tsx`、`endpoint-group-table.tsx`、`create-endpoint-group-dialog.tsx`、`endpoint-group-example.tsx`、`lib/services/endpoint-groups.ts`、`types/endpoint-group.ts`，侧栏"接口组"入口。`/api/endpoint-groups/*` 路由保留。

## 验收记录

- `npx tsc --noEmit`：0 错误。
- `pnpm build`：通过。
- 单测（vitest，`pnpm test`，9/9 通过）：markdown→纯文本干净剥离；不支持的 title 并入正文；不支持的 msgtype 回落 text；完全匹配透传；msgtype 匹配但字段不齐时 title 并入正文；钉钉 markdown→Bark 文本（title 保留独立字段）；无类型标记消息跨渠道补 text；单渠道失败不影响其他渠道（本地 echo 服务实测 details 汇总）。
- 本地 D1 迁移验证（两阶段：先应用 0012 灌样本，再应用 0014）：
  - 迁移前：endpoints 2、endpoint_channels 表不存在、groups 1、to_group 2、channels 4、user 1。
  - 迁移后：endpoints 3（组转接口 +1）、endpoint_channels 4（ep-single→ch-a、ep-member2→ch-d、grp-sample→{ch-a,ch-d} 并集）、groups 1、to_group 2、channels 4、user 1。无数据丢失，旧表未动。
- 本地 dev + 本地 D1 实测（测试账号凭据登录，无害本地 echo webhook，未走 CMCC）：
  - 列表页 200：表头只剩 名称/通知渠道/状态/操作，渠道徽章逐渠道渲染（双渠道接口两个徽章），可见 DOM 无模板全文。
  - `GET /api/endpoints`：`channels` 数组正确，`channelId` 为首渠道。
  - 设置改模板：`PATCH rule + channelIds` 后推送立即生效（新模板推到 3 个渠道，第三个新渠道收到降级后的可读纯文本）。
  - 双渠道送达：`POST /api/push/:id` 200，wecom 渠道收到原 markdown JSON，discord 渠道收到 `{"content":"服务告警\n\n磁盘不足，详见 面板 (https://example.com/dash)"}`（markdown 剥净、title 并入正文、可读）。
  - 失败隔离线上复验：坏渠道 + 好渠道接口推送返回 500 与 `1/2 个渠道推送成功，失败：fetch failed`，好渠道照常收到。
  - 旧推送地址：单接口 `POST /api/push/ep-single` 200 且收到原格式；接口组地址 `POST /api/push-group/grp-sample` 200，两渠道（成员渠道并集）都收到，details 汇总 2/2。
  - 旧字段兼容：`POST /api/endpoints` 仅传 `channelId` 创建成功；`GET /api/endpoint-groups` 200。
- 本地新增 `.env.local`（gitignored，dev 下 NextAuth 需要 `process.env.AUTH_SECRET`，`.dev.vars` 只进 Cloudflare 绑定），不入库。

## 已知取舍与说明

- 合并后一个接口一条模板共用全部渠道（简报已告知用户）：需按渠道差异化文案时拆多个接口。
- 列表页 RSC 数据中仍含 `rule` 字段（设置对话框编辑需要），但不在表格渲染；如后续要求网络层也不下发，需要新增单接口 GET 路由供设置对话框按需取。
- 降级为尽力而为：`actionCard` 等富格式跨渠道时按文本提取拼接，不保留按钮等交互元素。
- 未合 main、未部署；`push.outtw.com` 上线复验（/login、/status 200 等）待合 PR 部署后执行。
- 本地开发环境新增 vitest devDependency 与 `test` 脚本。


## Rebase 说明（协调员）

- 合 PR 时 main 已先合入 MCP v1（PR #14，b1b1bf8），原迁移 0013 与 MCP 的 0013_sleepy_storm 撞号。rebase 时把本线迁移重编号为 0014：用 drizzle-kit generate 重生成 DDL 与 snapshot，回填 INSERT 原样接在 0014 之后；pnpm-lock.yaml 取 main 版后重装补 vitest。rebase 后 tsc、build、vitest 9/9 与本地 D1 迁移重新验证通过。

DONE
