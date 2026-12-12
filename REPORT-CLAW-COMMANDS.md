# REPORT-CLAW-COMMANDS：Claw 渠道指令体系与 CMCC 短连轮询

## 实现内容

- 指令集（lib/commands/parser.ts）：帮助/状态/监控/追踪/确认/静默 X/恢复，中英文别名；只认已绑定接收人（engine.ts isBoundRecipient），其他人忽略不回复；无法识别文本仅对绑定接收人回复帮助提示；不含删除/改配置类操作
- AI 自然语言识别（lib/commands/ai.ts）：精确指令优先；对不上的文本交 Workers AI（`@cf/meta/llama-3.3-70b-instruct-fp8-fast`，走 `AI` 绑定，已写入 wrangler.example.jsonc 与 scripts/deploy.ts 类型、env.d.ts），限定映射到指令集 + 参数，zod 结构化校验，置信度 < 0.7 或映射不上回复确认/帮助，AI 失败回复帮助且精确指令不受影响；系统设置新增 AI 识别开关（默认开，appSettings `ai_command_enabled`）；每渠道限频 6 次/分钟；只有绑定接收人消息送 AI；推送历史只记指令名（sourceType=command）
- 微信个人（lib/weixin/poll.ts）：轮询入站提取文本指令并原渠道回复；轮询改为系统任务 `weixin_poll`（默认 5 分钟，下限随 tick）
- QQ（app/api/qq/webhook/route.ts + lib/qq/webhook.ts）：新增 webhook 回调端点，Ed25519 验签（公钥为 AppSecret，签名内容 timestamp+body），不过拒绝 401；C2C 消息解析指令并走被动回复窗口（带 msg_id，过期退化为主动）；面板 ⓘ 已写清回调 URL 填法；WS 网关按需连接保留
- CMCC（lib/cmcc/poll.ts + workers/do/cmcc/router.ts + short-connect.ts）：cron 任务 `cmcc_poll`（默认 5 分钟）短连网关取入站处理后断开；失败按 5 分钟起步指数退避、封顶 60 分钟停损，状态存在 DO storage 并在 /health 可见；推送按需连接不变，推送成功后顺带排空 inbox 处理积压指令（lib/push.ts → lib/commands/inbox.ts，QQ/CMCC 共用）
- 共用：指令执行记录进推送历史（PUSH_SOURCE_TYPES 新增 command）；系统设置任务频率新增微信轮询、CMCC 短连两类；全局静默期间推送暂存（上限 20 条，超出丢最旧），恢复（手动「恢复」或到期自动）后合并为一条补发到各 Claw 渠道

## 静默口径说明

静默期间所有走 pushToTarget 的推送暂存不发（历史照常记录为「已暂存」）；到期由 cron tick 自动恢复并合并补发，手动「恢复」立即补发

## 待 Roye 动作

- 在 q.qq.com 机器人「开发设置 → 事件订阅」配置回调地址为 https://<OnPush 域名>/api/qq/webhook 并开启单聊消息事件（面板 ⓘ 已有说明）
- 部署由协调员合并后执行；仓库机密 CRON_INTERVAL_MINUTES=1 与重新部署由协调员把控时序

## 验收自查

- tsc --noEmit 0 错误；pnpm build 通过；vitest 23 文件 300 例全过（含新单测 tests/claw-commands.test.ts 与本地模拟 tests/claw-commands-sim.test.ts）
- 本地模拟覆盖：三渠道入站指令与回复、非绑定接收人忽略、静默暂存与恢复补发、QQ 验签拒绝伪造、CMCC 短连取积压 + 退避停损、任务间隔设置（weixin_poll/cmcc_poll 进系统任务体系）

## 偏离定版口径处

- 无偏离；确认告警采用 appSettings 记录已确认 incident ID 的方式落地，未新增 incidents 表字段（避免动生产 D1 schema）

DONE
