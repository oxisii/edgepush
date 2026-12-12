# REPORT-SECURITY-FIX

分支：fix/security-audit（基底 origin/main f505161，含第一批 F01-F06）

## 修复状态

- F01 已修复：MCP 密钥管理（列表/创建/修改/删除/原文/轮换）与 /mcp 上下文改为实例所有者权限（首个用户固化于 app_settings），注册在已有用户时默认关闭，控制台密钥页非所有者重定向
- F02 已修复：settings 与 AI 模型测试改为所有者权限，GitHub 绑定/解绑仅限所有者且按 userId 更新/删除，不再全局删除绑定
- F03 已修复：channels、endpoints、weixin login 各 API 与全部控制台页面改走撤销感知守卫，无 sid 会话拒绝，middleware 仅作粗粒度存在性拦截
- F04 已修复：密码哈希迁移 PBKDF2-SHA256（100000 轮、独立随机盐、版本前缀），登录校验旧 SHA-256 哈希并当场升级，不锁门
- F05 已修复：新增统一出站策略（协议/端口/环回/私网/链路本地/元数据/内网后缀，重定向逐跳校验），覆盖 RSS 抓取（含 RSSHub）、监控 HTTP/TCP/API 探测、通用 Webhook
- F06 已修复：TG 指令主体改用 from.id，与 chatId 一同判定 owner，群聊成员不共享 owner，按成员 from.id 绑定档位，私聊绑定接收人行为不变
- F07 已修复：Stripe 时间戳整数解析加 ±5 分钟时差校验，Stripe 事件 id 与 GitHub x-github-delivery（缺失回退签名体哈希）经 app_settings 单条 INSERT ON CONFLICT DO NOTHING RETURNING 原子认领去重，重复投递返回 duplicate 并记录拒绝日志
- F08 已修复：集成、监控、心跳、定时推送在控制台写入与 MCP 工具写入均校验目标端点归属，后台执行（集成回调、监控通知、心跳超时、定时发送）按发起用户校验目标归属，跨账号目标统一 403/400 拒绝
- F09 已修复：监控新增 is_public 默认私有开关（drizzle/0025 迁移加列并把现有 is_active=1 的监控置为公开，保持 Roye 现有活跃监控可见），状态页只返回公开监控，公开事故仅限公开监控且摘要脱敏为粗粒度描述，公开 DTO 不含原始诊断 detail
- F10 已修复：推送档指令门禁扩展到 status/monitor/confirm/track/mute/resume，监控与告警读取、确认、AI 上下文全部按监控所有者范围过滤，全局静默需实例所有者或全部档密钥，通道级静默不受影响
- F11 已修复：通用 Webhook 移除请求头/正文日志，下游失败只保留 HTTP 状态码，渠道错误信息在推送详情里统一截断 200 字符
- F12 已修复：新增统一 URL 脱敏（去除用户信息与整条查询串），订阅列表/详情响应、推送载荷 sourceUrl/source、MCP 返回（含最新条目链接）统一脱敏，编辑提交脱敏回显地址时保留原抓取地址不重置已见记录，真正换源仍重新解析
- F13 已修复：新增流式响应体读取上限（监控 1MB、订阅 2MB、回调入站 256KB），入站回调先限体积再验签，监控与订阅的超时窗口延续到响应体读完，XML 条目数上限 200
- F14 已修复：新增原子计数限流（单条 upsert RETURNING），登录按用户名 10 次/5 分钟与按 IP 30 次/5 分钟，MCP 按密钥 120 次/分钟，心跳按 ID 30 次/5 分钟，公开推送入口（push/opush/bark/短地址）按端点 120 次/分钟且仅对存在的端点计数
- F15 已修复：定时推送改单条 UPDATE ... RETURNING 原子认领（pending 到期 + sending 租约 10 分钟），失败退避重试（5 分钟起步指数退避加抖动、上限 3 次后标 failed），返回失败对象不再标 sent，每日任务成功后回 pending 并清零 attempts，手动全实例执行（schedules/run、monitors/run）限实例所有者

## 回归测试

- 第一批：tests/security-owner.test.ts、tests/security-sessions.test.ts、tests/password-hash.test.ts、tests/outbound-policy.test.ts、tests/tg-group-identity.test.ts
- 第二批：tests/security-webhook-replay.test.ts（F07/F13 入站）、tests/security-target-ownership.test.ts（F08 写入与后台侧 + F15 手动路由）、tests/security-status-page.test.ts（F09）、tests/security-push-tier.test.ts（F10）、tests/security-webhook-logging.test.ts（F11）、tests/security-rss-credentials.test.ts 与 tests/security-following-edit.test.ts（F12）、tests/security-body-limits.test.ts（F13）、tests/security-rate-limit.test.ts（F14）、tests/security-schedules.test.ts（F15）
- 同步更新受档位门禁与脱敏口径影响的既有测试（mcp-sanitize、tg-commands、tg-commands-sim、claw-commands、claw-commands-sim、qq-poll、channel-key-bindings）

## 验收

- tsc --noEmit 0 错误；pnpm build（next build）通过；vitest 52 文件 640 用例全部通过
- 本地实测（本地 D1 + dev server + opennextjs preview workerd）：
  - 重放拒绝：同一 Stripe 事件与同一 GitHub delivery 二次投递返回 duplicate 且不再推送，过期时间戳签名 401
  - 目标归属拒绝：他人端点作为集成/监控/心跳/定时推送目标创建与修改均 400/403，后台发送目标不属发起用户 403
  - 状态页脱敏：preview 环境公开监控可见、私有监控及其事故不出现，事故摘要只显示粗粒度描述（原始关键字与内网 IP 不出现在响应）
  - 推送档越权拒绝：推送档执行监控/最近/状态/追踪/静默/恢复均拒绝，全局静默非实例所有者拒绝
  - 限流生效：本地 preview 连续心跳打卡第 31 次起返回 429，正常 5 分钟 cron 心跳不受影响；推送/MCP/登录同口径有 vitest 覆盖
  - 定时不重复发送：同一时刻两轮执行只推送一次，失败退避重试且超限标 failed
- drizzle/0025 迁移在本地 D1 应用成功，未触碰生产 D1

## 备注

- F14 限流计数存 app_settings，窗口重置自管理，限流 key 均带独立前缀，误伤阈值按正常使用上限留足余量
- F09 迁移口径：is_public 默认私有，迁移时把现有 is_active=1 的监控置为公开；此后新建监控默认不公开，需在编辑面板打开
- 开发模式 RSC 调试流会带原始行的 dev 调试数据（React dev 调试块），生产构建验证无此现象

## 状态

BATCH1 DONE
BATCH2 DONE
