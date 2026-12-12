# REPORT-TG-COMMANDS：Telegram Bot 双向指令

## 实现内容

### 1. Telegram webhook 入站

- 入站端点 `app/api/telegram/webhook/[channelId]/route.ts`：按渠道 id 区分端点，多 bot 各用各的地址；只处理 `type=telegram` 的渠道
- secret 校验：取 `X-Telegram-Bot-Api-Secret-Token` 头与渠道 `secret` 列比对，长度不同直接拒绝，长度相同再逐字符异或累加比较，空 secret 一律拒绝；不通过返回 401 `invalid_secret`，渠道停用返回 200 跳过，其余一律 200 避免 Telegram 重投风暴
- 入站文本交 `lib/telegram/inbound.ts` → 现有指令核心 `processInboundText`：只认已绑定 chat（`channel.chatId`），其他人静默不回复；限频（每渠道 6 次/分钟）与推送历史（`sourceType=command`）同 Claw 口径；回复走 `sendMessage`，超 4000 字分条
- 面板操作 `app/api/telegram/webhook/setup/route.ts`：一次调用同时完成 `setWebhook`（指向本站本渠道端点并带 secret）与 `setMyCommands`（`/help /status /monitors /following /ack /mute /resume`，中文描述），secret 首次生成 32 位 URL 安全随机串存回渠道；菜单注册失败不影响 webhook 结果，错误单独回给面板
- 状态可见 `app/api/telegram/webhook/status/route.ts`：`getWebhookInfo` 的地址、待处理更新数、最近错误；域名取自 `x-forwarded-proto/host`，与面板实际访问域名一致
- 说明全部折进通道表单的 ⓘ（`components/channel-form/telegram-fields.tsx`）：互斥关系、重设时机、先保存再设置
- 附带 `app/api/telegram/webhook/delete/route.ts` + 「删除 webhook」按钮：ⓘ 里写明 webhook 与 getUpdates 互斥，得给出对应的回退动作，否则用户按说明操作会卡在「获取会话 ID」取不到消息
- 未在本机对生产 bot 调 `setWebhook`/`setMyCommands`；唯一真实调用是本地面板用假 token 触发的 `getWebhookInfo`（Telegram 回 401，面板按失败态展示）

### 2. 绑定口径

以渠道已配置的 `chatId` 为准：入站消息的 `chat.id` 与 `chatId` 严格相等才处理，群聊按群 id 绑定。**不学 chatId**：Telegram 渠道建表时就强制要求 Chat ID（`insertChannelSchema` 的 telegram refine），不存在「未配置」的合法渠道；未配置或空白时入站一律静默忽略。理由与取舍：QQ/CMCC 用「首条消息学接收人」是因为平台侧拿不到 id，Telegram 侧面板已有「获取会话 ID」按钮且能人工核对，学习模式反而会让陌生 chat 一条消息就抢走绑定。

### 3. AI 个性化提示词

- `lib/commands/context.ts`：`collectAiCommandContext` 从库里取监控（名 + 状态）、追踪名、渠道名、用户时区与墙钟时间、全局静默截止，`buildSystemPrompt` 拼成系统提示词；原先用户消息里塞指令说明的结构改成「系统消息带指令集与上下文，用户消息只放原话」
- 提示词内含口语示例（「把蓝点网那个静默了」「别吵我十分钟」「这个通道先静一会儿」「都恢复吧」「最近咋样」等），明确「指代结合上下文解析到具体对象」「只执行指令集内的操作」
- 自定义提示词：系统设置 AI 区的输入附加在系统提示词末尾（`用户自定义说法与偏好：…`），留空或空白不附加；上限 500 字，前端计数器 + 保存前校验 + 服务端 zod 校验三层
- 输出仍走 `aiOutputSchema`（指令名枚举 + minutes + scope + confidence）zod 校验，置信度 < 0.7 视为未识别，提示词不放宽指令集

### 4. 未识别回复

指令核心 `lib/commands/engine.ts` 一处改动，全部指令渠道（微信/QQ/CMCC/TG）共用：识别不了时先回「没有识别到指令，回复「帮助」查看全部指令」，再补第二条 `helpText()` 全量指令菜单；AI 调用失败回「识别服务暂时不可用，回复「帮助」查看全部指令」+ 同一条菜单。精确指令（含「静默」缺时长）不受影响。

### 5. 「最近」改名

- `confirm` 指令的展示名改为「最近」，帮助与菜单描述为「最近：查看最近告警并确认最近未确认一条」；「确认」「确认告警」「confirm」保留为别名，另收 `ack`（Telegram 原生菜单名）
- 行为改为：列出最近 10 条告警（含状态：故障中未确认 / 已恢复未确认 / 已确认），只确认最近一条未确认的（原实现会把 50 条待确认全确认），已确认记录仍存 `app_settings.command_confirmed_incidents`，不新增表字段

### 6. 语义加宽与代码补齐

- 中文数字时长：`十分钟 / 十五分钟 / 三十分钟 / 半小时 / 半个小时 / 两小时 / 一个半小时 / 半天 / 一百二十分钟` 都能解析，`parseNumberToken` 支持十/百位与「半」；纯数字后缀（`/mute 30`）也按分钟
- 斜杠与 @机器人：`/status`、`/mute@onpush_bot 20`、`/ack`、`/monitors`、`/following` 归一化后走同一套精确指令
- 精确解析失败落 AI：`静默一会儿` 这类「是指令但缺参数」不再直接回「请带上时长」，先交 AI 识别，AI 也识别不出才回时长提示 + 菜单
- 渠道级静默：`静默此通道 / 静默本渠道 / 静默当前通道 X` 只静默当前渠道，`恢复此通道` 只解除当前渠道。存储用 `app_settings.command_channel_mute`（渠道 id → 截止时间 ISO），不动机器人表结构；到期由 cron tick 的 `maybeAutoResumeMute` → `resumeExpiredChannelMutes` 清理并向该渠道发一条「本通道静默已到期，恢复推送」；发送层在 `lib/push.ts` 过滤，命中时该渠道明细记「本通道静默中，已跳过」（status=skip，不计失败），渠道测试消息不受影响；与全局静默独立，互不覆盖

### 7. AI 模型可配置

- `lib/commands/model.ts`：预设 `Llama 3.3 70B（默认）/ Llama 3.1 8B / Mistral Small 3.1 24B / Gemma 3 12B` + 「自定义模型名」手填（≤80 字符，只允许字母数字与 `@ / . _ : -`），存 `app_settings.ai_command_model`，改完下一次识别即生效，默认值不写库
- 不做实时模型列表、不预置 token、不用变量占位
- 手填框旁「测试」按钮 → `app/api/settings/ai-model-test`，用该模型跑一次最小请求，回「模型可用 / 模型不可用」toast
- 所选模型调用失败自动回落默认模型重试一次（默认模型自己失败才算识别失败），单测用调用序列固定

## 验证

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错误 |
| `pnpm build` | 通过，路由表含 4 个 `/api/telegram/webhook/*` 与 `/api/settings/ai-model-test` |
| `npx vitest run` | 31 文件 / 403 例全通过（基线 29 文件 362 例，新增 `tests/tg-commands.test.ts` 35 例、`tests/tg-commands-sim.test.ts` 6 例，原 Claw 两文件按新未识别口径改断言） |
| 本地 HTTP 实测（`next dev` + 本地 D1，真实 route handler） | 伪造 secret → 401 `invalid_secret`；缺头 → 401；正确 secret + `/status` → 200 `{handled:true,command:"status"}`；未绑定 chat → 200 `{handled:false}`；`最近` → `confirm`；`静默此通道十分钟` → `mute`；`今天天气不错` → `handled:true, command:null`（两条回复） |
| 本地 D1 落库核对 | `command_channel_mute` 只有该渠道 id 与未来截止时间；`ai_command_prompt` 为面板保存的文本；限频戳按渠道记录 |
| 真浏览器（Chromium，`playwright` 驱动，脚本与截图在 `/tmp/onpush-ui-check`、`/tmp/onpush-tg-shots`） | 26/27 项通过 |

新增单测覆盖清单（简报要求项 → 用例）：secret 校验（生成格式、正确通过、篡改/空/伪造拒绝、渠道无 secret 拒绝）、绑定校验（未绑定 chat 不发消息、未配置 chatId 不发消息、群聊按群 id）、指令分发 mock（`/status` 回复走 sendMessage、中文指令、@机器人、限频第 7 条只回提示）、上下文注入拼装、自定义提示词附加与留空、超长提示词与非法模型名拒绝、中文数字时长、渠道级静默（存储/互不影响/到期清理/指令写入与恢复）、未识别菜单（两条、第二条等于 helpText）、最近改名与只确认一条、模型回落（调用序列 `[自定义, 默认]`）、试连可用与不可用、setWebhook 带 secret 与 setMyCommands 同一次操作、菜单注册失败不影响 webhook。

浏览器实测要点（截图见 `/tmp/onpush-tg-shots`）：渠道列表与编辑对话框（桌面 + 390px + 深色）出现「双向指令」区块、三个按钮与状态行且无横向溢出；ⓘ 文案含「getUpdates 互斥」「改了 Bot Token 要重新点一次」；系统设置「AI 识别」区（桌面/390px/深色）有开关、模型下拉 + 测试按钮、自定义提示词与字数计数器；选「自定义模型名」后出现输入框；保存后 `GET /api/settings` 读回模型与提示词、刷新后仍在；API 层面 501 字提示词 400、非法模型名 400、默认模型 200；测试按钮给出「模型可用/不可用」反馈。

已知两点（都不是本线引入）：深色下 Next dev 会报一条 React hydration 属性不一致，原因是 `app/layout.tsx` 的内联主题脚本先改 `data-mode`，未改动的 `/endpoints` 同样复现；本地 `next dev` 没有 AI 绑定（`getPlatformProxy` 对 AI 绑定要求远程会话，需 `CLOUDFLARE_API_TOKEN`），所以「测试」按钮在本机只会走「模型不可用」分支，真实模型连通性要在部署后点一次确认。

## 偏离与说明

- 渠道级静默没有新增表字段，落在 `app_settings.command_channel_mute`（JSON），与既有「全局静默」「已确认告警」同一种落地方式，避免动生产 D1 schema
- 除简报要求外补了「删除 webhook」按钮与 `app/api/telegram/webhook/delete`：ⓘ 已写明 webhook 与 getUpdates 互斥，没有回退入口的话用户按说明操作会卡死
- 「最近」保留内部指令名 `confirm`（只改用户可见名称与行为），避免动 AI 输出枚举与已存设置
- 渠道静默到期不补发静默期间跳过的推送（与全局静默的「暂存后合并补发」有意不同：全局是短时避扰，渠道是「这个通道先别推」，补发反而打扰）
- 移动端截图用 Playwright 驱动 Chromium 的 390px 视口，未用真机

## 待 Roye 面板操作

1. 在「通知渠道」里打开 Telegram 渠道，先保存，再点「设置 webhook 与指令菜单」，看到「webhook 已指向本通道，指令菜单已注册」后，在 Telegram 里点输入框旁的菜单确认 7 条指令与中文描述都在
2. 想换指令触发方式时用「删除 webhook」退回 getUpdates；换域名或改 Bot Token 后要重新设置一次
3. 「系统设置 → AI 识别」按需选预设或手填模型名，点「测试」确认「模型可用」；自定义提示词写完保存，可先用一句口语在 Telegram 里试识别是否落到预期对象
4. 合并与部署由协调员做；部署后建议先用自家 bot 走一遍 `/status`、「最近」、「静默此通道十分钟」、「这个通道恢复吧」，确认线上 webhook 与 AI 绑定都正常

DONE
