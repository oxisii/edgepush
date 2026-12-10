# QQ 频道设置面板布局 + msgseq 去重修复报告

分支 `fix/qq-panel-layout-msgseq`，工作树 `/data/workspace/onpush-qq-panel`，基底 `origin/main` @ `2f1639f`。

## 一、改动（5 个文件，+124 / −11）

### 1. 面板布局：`components/channel-form/qq-fields.tsx`

- 默认接收人不再截断：原 `status.recipient.id.slice(0, 12) + "…"` 改为完整 openid，等宽字体（`font-mono`）、`break-all` 可换行。
- 接收人右侧加「复制」按钮，复用组件里已有的 `copyText`，复制完整 openid（提示「默认接收人 openid已复制」）。
- 「最近错误」从原来与接收人同行的 `<span className="ml-2">` 拆成独立 `<div>`，只在自己成行时显示（`break-words`），没有错误时不占位。
- 来源说明（如「已绑定，最近入站发送方」）降为 `text-xs` 次要文本，跟在 id 后面，不再喧宾夺主。
- 其余未改动：AppID / AppSecret、四个按钮（刷新状态 / 建立连接 / 显示加好友二维码 / 测试）、连接状态、二维码区、接收人 openid 输入框。

### 2. msgseq 去重：`workers/do/qq/router.ts`、`workers/do/qq/protocol.ts`、`lib/qq/api.ts`

根因（已复核 origin/main）：主动推送分支 `let msgSeq = 1` 写死，且 `lib/qq/api.ts` 只在**带 `msg_id`** 时才写 `payload.msg_seq`——所以主动消息实际上连 `msg_seq` 都没发，QQ 按默认 1 处理，5 分钟内第二次发同一条就 40054005。

修法：

- `protocol.ts` 新增 `MSG_SEQ_KEY = "sendMsgSeq"`。
- `router.ts` 新增 `nextActiveMsgSeq(host)`：从 DO 持久化存储读计数器、+1、写回，DO 重启后继续递增。
  - 主动分支：`msgSeq = await nextActiveMsgSeq(host)`。
  - 40034005 fallback（被动回复窗口过期转主动）：由 `sendC2cText(..., {})` 改为 `sendC2cText(..., { msgSeq: await nextActiveMsgSeq(host) })`。
- `lib/qq/api.ts`：`msg_seq` 从「仅带 `msg_id` 时写」改为「显式传了 `msgSeq` 也写」，其余报文结构、请求方式、端点全部不变；不传 `msgSeq` 的老调用方报文与改动前逐字节一致。

**一处刻意的取舍（与简报字面不同，说明理由）**：简报写「每次发送 +1」的单计数器，我保留了两条序号来源——

- 被动回复分支维持原样（`(last.seq || 0) + 1` 存回 `LAST_INBOUND_KEY`）。按 QQ 文档，被动回复的 `msg_seq` 是「与 `msg_id` 联合使用」的回复序号，作用域是该 `msg_id`；这条路径在生产上已验证可用，改成全局计数器会让每条新 `msg_id` 的首个回复从一个很大的序号开始，风险不对等。
- 主动消息（无 `msg_id`，正是报错的那条路径）用新的持久化计数器，每次发送唯一且递增；fallback 同样走计数器。

两条都是持久化的、每次都递增；被动路径行为零变化，符合验收里「被动回复路径不受影响」。

### 3. 回归测试：`tests/qq-channel.test.ts`（+3 例，共 19 例）

- 主动消息连续两次发送取 `msgSeq` 1、2，并断言 DO 存储里的计数器为 2。
- 被动回复遇 40034005 时 fallback 传计数器序号而不是空对象（断言第二次调用形如 `{ msgSeq: 1 }`、无 `msgId`）。
- API 层：主动消息（无 `msg_id`）显式传 `msgSeq` 时 `msg_seq` 确实出现在报文里。
- 原有被动回复用例（`{ msgId, msgSeq: 1 }`）未改、仍通过，作为「被动路径不受影响」的回归锚点。

## 二、验证

| 项 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错误 |
| `npx vitest run` | 3 文件 / 58 例全通过（QQ 19 例含 3 个新增） |
| `pnpm build`（next build） | 通过 |
| OpenNext 构建 + `wrangler dev`（真 workerd：真 DO + 本地 D1） | 14/14 检查通过 |
| `next dev` + 真浏览器（面板 DOM / 剪贴板 / 截图） | 18/18 检查通过 |

### A. workerd 全链路（真 DO、真 `lib/qq/api.ts`、本地 D1、QQ 官方 API 本地替身）

替身严格模拟 QQ 去重规则：同一 `openid` + 同一 `msg_seq`（不传按 1）5 分钟内重复 → `400 {err_code:40054005,"消息被去重"}`。

- **主动消息**：同一内容连发两次（经 `/api/push/<endpoint>` → QQ 渠道 → DO → 替身），两次都 200，替身收到 `msg_seq = 4` 和 `5`，`result=sent`，无一条被判重复。同一路径在改动前连发两次，第二次必是 40054005（下方对照）。
- **对照组**：直接用改动前的线上报文形态（`{msg_type:0, content}`，无 `msg_seq`）打替身 `POST /v2/users/<openid>/messages` 两次 → 第一次 200，第二次 `{"err_code":40054005,"message":"消息被去重"}`。证明替身的去重模型与 Roye 截图里的报错同一回事，也证明修的是它。
- **被动回复**：`/api/qq/connect` 让 DO 连上替身网关，替身推一条 `C2C_MESSAGE_CREATE` 完成接收人绑定（openid `DC126AE5EF42AABBCCDDEEFF0011223344556677`）；随后两次推送都带 `msg_id=STUB_INBOUND_MSG_1`、`msg_seq` 1→2，两次 200。
- **错误态**：让替身强制返回 40054005，`/api/qq/status` 返回 `lastError = "QQ API 消息被去重 (code=40054005, HTTP 400)"`，与截图里那行字完全一致。

### B. 面板（`next dev` + Chromium，用上一段 workerd 链路取到的真实 `/api/qq/status` 报文喂给面板）

- 默认接收人：完整 40 位 openid 全量渲染、`scrollWidth <= clientWidth`（未被裁剪）、无省略号、字体 `Geist Mono, ui-monospace...`。
- 复制按钮与 openid 同一行；点击后 `navigator.clipboard.readText()` === 完整 openid，出现「已复制」提示。
- 健康状态时没有「最近错误」节点（不占位）。
- 有错误时：「最近错误」是独立节点（`errEl !== labelEl`），其 `top` 在接收人行 `bottom` 之下（698.5 vs 682.5），颜色为 danger（`oklch(0.505 0.213 27.518)`），同时接收人仍完整可见。
- 深色主题、390px 移动端同样成立；移动端无横向溢出。
- 面板其余部分未变：`AppID*`、`AppSecret*`、`接收人 openid（可选）` 标签齐全，四个按钮 `刷新状态 / 建立连接 / 显示加好友二维码 / 测试` 齐全，`连接状态：` 一行仍在。
- 截图：`/tmp/onpush-qq-panel-shots/dialog-healthy-light.png`、`dialog-error-light.png`、`dialog-error-dark.png`、`dialog-error-mobile-dark.png`（临时 scratch 目录，未入库）；逐项结果见同目录 `results-panel.json`、`results-api.json`。

### C. 环境备注（不影响改动，但下次照抄会踩）

- **`node_modules` 软链打断了两个工具链**：Turbopack 直接 `Symlink node_modules is invalid, it points out of the filesystem root`；OpenNext 的 esbuild 因路径落到 `../edgepush/node_modules/.pnpm/...` 而无法处理 `sharp` 的 `.node`。改用 `cp -al`（硬链接克隆，同一批 inode，几乎不占额外磁盘）后两者都正常。当前工作树里 `node_modules` 是硬链接克隆目录，不是软链；它被 gitignore，不影响提交。
- **`next dev` 跑不了 DO**：DO 与应用同 worker，本地 dev 会警告 `These will not work in local development`。真 DO 只能走 `opennextjs-cloudflare build` + `wrangler dev`（本地 D1 + miniflare DO）。
- **workerd 预览下 middleware 里 `auth()` 拿不到会话**（`/channels`、`/api/channels*` 被 middleware 判未登录 → 307/401），但同一 worker 里 route handler 的 `auth()` 正常（`/api/qq/status`、`/api/push/*` 都通）。看起来是 OpenNext middleware bundle 的本地环境差异，生产一直正常，未在本线修（超出简报范围）。所以面板用 `next dev` 验，DO/推送用 `wrangler dev` 验。
- 本地临时文件均为 gitignore 项：`wrangler.jsonc`（含本地替身地址 `QQ_API_BASE=http://127.0.0.1:8901`、去掉了 `global_fetch_strictly_public`）、`.dev.vars`、`.env.local`、`.wrangler/`、`.next/`、`.open-next/`。替身脚本 `/tmp/onpush-qq-stub/stub.cjs`。

## 三、缺口 / 需要 Roye 自己做的

1. **线上实发未验证**：按简报要求没有往生产 QQ 频道发测试推送。请在真实 QQ 频道设置面板里连点两次「测试」，确认第二次不再出现 `最近错误：QQ API 消息被去重 (code=40054005, HTTP 400)`。替身只能证明报文序号已唯一。
2. **未合并、未部署**：本次只按要求把分支推到 origin，没有走 PR 合 main、没有部署 `push.outtw.com`、没有推 CMCC。线上生效需要合并 + 部署后，再按第 1 条复验。
3. 主动消息计数器是每条消息 +1 且持久化，长期看数值会一直增长（无溢出问题，QQ 也未给上限）；如果以后想按天重置，需要额外约定。

DONE
