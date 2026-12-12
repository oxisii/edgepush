# REPORT-COMMAND-KEY：OnPush 通道绑定 MCP 密钥授权

分支：`feat/command-key-auth`，基底 origin/main 770c4c7。实现 2026-12-12 简报「通道绑定 MCP 密钥」定版口径。

## 实现内容

- Schema：`channel_key_bindings`（channel_id + sender_id 唯一、mcp_key_id 索引、双外键 cascade 删除），迁移 `drizzle/0023_nice_wendigo.sql`（工作树已有草稿，核对符合简报后保留）。
- 绑定流程（`lib/commands/binding.ts` + `lib/commands/engine.ts`，全部指令渠道通用，微信/QQ/CMCC/TG 共走 `processInboundText`）：
  - 两步绑定：未授权发送者发「绑定」，回复提示，5 分钟内下一条消息按 MCP 密钥验证，通过则绑定成功并回复可用指令菜单；超时需重发「绑定」。
  - 一步绑定：「/bind 密钥」「绑定 密钥」直接绑定。
  - 安全：密钥消息不进推送历史原文（单测断言历史 JSON 不含 key）；验证恒定时间比较（SHA-256 后 XOR，无候选时仍做一次哑比较）；错误尝试 10 分钟内 5 次锁定 10 分钟；绑定等待态有超时。
- 档位铁律：AI 只做意图识别，提示词未写任何权限规则；档位校验在代码层确定性执行（`commandAllowedForTier`），越档指令系统直接拒绝并回复无权限。映射：push 档 = 推送类 + 只读（help/status/monitor/confirm/测试推送），full 档 = 全部（另加 track/mute/resume）。新增「测试推送」指令作为推送类代表。
- 密钥失效联动：删除靠外键 cascade；重置（regenerate）时删除该密钥全部绑定；改档/停用在查询时实时生效（绑定读取密钥当前 tier/enabled）。
- 面板：`/mcp-keys` 页新增「通道绑定授权」列表（渠道、发送者、密钥备注、档位、绑定时间），可撤销；API 为 `GET /api/mcp-keys/bindings`、`DELETE /api/mcp-keys/bindings/[id]`（校验渠道归属当前用户）。
- 已绑定接收人原有全部权限不变（不进绑定流程）。

## 验收

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过。
- `vitest run` 全量 477 通过，其中新增 `tests/channel-key-bindings.test.ts` 17 个：绑定请求解析、两步/一步绑定、错误密钥、限频锁定、等待超时、静默忽略、密钥不进历史、推送档越档拒绝、全部档全量可用、密钥删除/停用失效、改档同步、撤销后忽略、接收人权限不变。既有 5 个命令相关测试的 db stub 补了新表。
- 未写生产 D1 测试数据，未动生产 MCP 密钥；浏览器面板查看未在本环境执行，UI 走服务端渲染 + 既有组件，逻辑已覆盖。

## 备注

- 档位映射为实现口径：push 档对应 MCP push 档能力（推送 + 只读查询），full 档对应全部；"只能测试推送"按设计段"推送类指令（测试推送等）"理解为推送类 + 只读集合。
- 未合 main、未部署，合并部署由协调员处理。

DONE
