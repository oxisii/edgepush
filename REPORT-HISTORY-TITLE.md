# REPORT-HISTORY-TITLE

## 结论

推送历史标题提取收敛为两级：取标题，没有就取正文首行。CloudMail 通知类接口的历史行不再落到「（无内容）」，标题显示渲染内容首行。上一轮按旧口径加进来的「从入站载荷字段找标题」那一层（`subject` 等键、递归拍平后按路径挑文本）已整段删除，对应单测一并删除。

## CloudMail 模板渲染形态

协调员已只读核查生产 D1，结论按原样采用（本次未再查生产库）：

- 两个名为「CloudMail 通知」的接口：模板渲染结果只有 `msg_type` 与 `content` 两个顶层键，没有 `title` / `text` 顶层字段；模板变量是 `body.subject`、`body.sendEmail`、`body.sendName`、`body.toEmail`、`body.code`、`body.createTime`。渲染后的 `content` 里含邮件主题等文本。
- 另一个 CloudMail 接口：模板是 `text` + `msgtype`，变量含 `body.subject` 与 `truncate(body.text, 1200)`。
- 生产 `push_history` 里 CloudMail 通知的历史行 `title` 与 `summary` 长度均为 0，界面显示「（无内容）」。

代码侧对应关系：`sendToEndpoint` 用 `safeInterpolate(rule, { body: payload })` 渲染后 `JSON.parse` 成 `messageObj`，再交给 `sendToChannels` → `recordPushHistory`。所以记录层拿到的是渲染后的消息对象，不是入站请求体：

- 嵌套形态：`{ msg_type: "text", content: { text: "..." } }`，`content` 是对象，正文在 `content.text`
- 字符串形态：`{ text: "...", msgtype: "text" }`，正文在 `text`
- 追踪 / SMSinBox 形态：`{ title: "...", text: "..." }`，标题在 `title`

通道侧模板同样印证这些形态：`lib/channels/cloudmail-webhook.ts` 里 CloudMail 模板对飞书/钉钉类通道用 `content.text` 或 `content`，对 Bark 用 `title` + `body`，对微信类用 `text` + `msgtype`。

## 两级提取规则

`extractPushContent`（`lib/push-history.ts`）：

1. 取标题：`messageObj.title` 为非空字符串就用它，空白折叠
2. 没有标题：取正文首行——按 `text` → `body` → `markdown` → `content` 依次找第一条非空正文，`content` 是对象时取其内部字符串（如 `content.text`），按换行拼起来取第一行非空内容，空白折叠后截断到 100 字
3. 真空：标题为 `null`、摘要为空串，界面照旧显示「（无内容）」

不做入站载荷那一层：不读请求体的 `subject` / `message` 等字段，不按路径在全对象里搜 `subject` / `title`。

摘要与标题口径协调：标题来自 `title` 字段时摘要仍取整段正文（原逻辑不变）；标题来自正文首行时，摘要跳过这一行取其余内容，避免详情弹窗里标题与摘要完全重复；首行之外没有内容时摘要退回整行，保证摘要不至于无故为空。摘要仍按原逻辑空白折叠后截断 100 字。

## 改动文件

- `lib/push-history.ts`：重写 `extractPushContent`；新增 `collectText` / `bodyLines` / `collapseText`，删除旧的 `TITLE_KEYS` / `BODY_KEYS` 多键挑取、`flattenEntries`、`pickText`、`joinText`、`firstLine`
- `tests/push-history.test.ts`：提取单测收敛到三类用例——有标题取标题、无标题取首行、真空，另覆盖 CloudMail `msg_type`/`content` 嵌套形态、`text`/`msgtype` 字符串形态、markdown 形态、首行超 100 字截断、空标题与空正文；`sendToEndpoint` 三例改按新口径断言（CloudMail 嵌套、CloudMail 简版、追踪形态），并把 webhook 的 `fetch` 用 `vi.stubGlobal` 打桩，测试不再发真实请求
- `app/(console)/push-history/push-history-manager.tsx`：详情弹窗 `DialogHeader` 加 `pr-10`（见下节）

## 详情弹窗标题避让关闭按钮

影响面判断：关闭按钮是 `components/ui/dialog.tsx` 里 `DialogContent` 的 `absolute right-4 top-4` 子元素，全局共用。改共用层会给所有弹窗的标题区加右内边距（如设置页、接口编辑等短标题弹窗一起变窄），影响面大且无必要。改为在推送历史详情弹窗自身的 `DialogHeader` 加 `pr-10`，只影响这一个弹窗的标题与描述区，`pr-10` = 40px，正好让开「right-4 + p-1 + 16px 图标」共 40px 宽的按钮区域。

本地 dev 真浏览器（Chromium + playwright-core）实测长标题（`【新邮件】季度对账单已生成请尽快核对附件中的明细与开票信息避免逾期影响后续结算流程`，40 字）：

| 视口 | 标题行数 | 标题右边界 | 关闭按钮左边界 | 结果 |
|------|----------|------------|----------------|------|
| 1440×900 | 2 行 | 911px | 935px | 不重叠 |
| 390×844 | 3 行 | 321px | 337px | 不重叠 |

同一次测量里把 `padding-right` 置 0 复现原始 bug：桌面标题右边界 951px 越过按钮左边界 935px，390px 下 361px 越过 337px，确认重叠确由标题区右内边距缺失引起，改动后消失。截图：`/tmp/onpush-e2e/dialog-desktop.png`、`/tmp/onpush-e2e/dialog-mobile390.png`

## 验证结果

- `tsc --noEmit`：0 错误
- `pnpm build`：通过（Next.js 15.5.27，产物含 `/push-history`）
- `pnpm test`（vitest 全量）：16 文件 226 例全过
- 本地 dev + 本地 D1（`.wrangler` 自有状态）+ 本地 echo webhook 通道（`127.0.0.1:4321`）实测三形态推送，落库结果：

| 接口 | 渲染消息形态 | title | summary |
|------|--------------|-------|---------|
| CloudMail 通知 | `msg_type` + `content.text`（嵌套） | `【新邮件】季度对账单已生成请尽快核对附件中的明细与开票信息避免逾期影响后续结算流程` | `发件：财务部 <bill@example.com> 收件：you@example.com 验证码：123456 时间：2026-12-12 01:05:00` |
| CloudMail 通知简版 | `text` + `msgtype` | `月度账单提醒` | `本月账单见附件，请及时处理` |
| SMSinBox（追踪形态） | `title` + `text` | `新短信` | `验证码 1234` |

- 真空形态（`{ msg_type: "text", content: { text: "" } }` + 空载荷）实测：`title` 为 `null`、`summary` 为空串，列表仍显示「（无内容）」，与改造前一致
- 原有追踪 / SMSinBox 形态记录不回归：标题原样保留，摘要仍是整段正文
- 页面实测：`/push-history` 桌面与 390px 列表标题正常显示首行，不再出现「（无内容）」；详情弹窗标题换行不压关闭按钮

## 边界与未做项

- 已记录的旧行不回填：当时没有存下正文，只保证新记录正确
- 推送行为本身未改，只动 `recordPushHistory` 的标题/摘要提取；界面文案未改
- 摘要与标题在「正文只有一行」时会相同（标题即该行，摘要退回整行），这是有意的：宁可重复也不让摘要为空
- 数据库无迁移，未写生产 D1，未发真实渠道推送；实测数据全部落在工作树本地 `.wrangler`，登录用测试账号 `histuser` 也只存在于本地库
- 本地 dev 需要 `AUTH_SECRET`：按前几轮惯例临时写 `.env.local`（gitignored），验证完已清空回 0 字节；`.dev.vars` 未改
- 未合 main、未部署，合并部署由协调员处理

DONE
