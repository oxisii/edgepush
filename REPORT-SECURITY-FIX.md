# REPORT-SECURITY-FIX

分支：fix/security-audit（基底 origin/main 954810d）

## 修复状态

- F01 已修复：MCP 密钥管理（列表/创建/修改/删除/原文/轮换）与 /mcp 上下文改为实例所有者权限（首个用户固化于 app_settings），注册在已有用户时默认关闭，控制台密钥页非所有者重定向
- F02 已修复：settings 与 AI 模型测试改为所有者权限，GitHub 绑定/解绑仅限所有者且按 userId 更新/删除，不再全局删除绑定
- F03 已修复：channels、endpoints、weixin login 各 API 与全部控制台页面改走撤销感知守卫，无 sid 会话拒绝，middleware 仅作粗粒度存在性拦截
- F04 已修复：密码哈希迁移 PBKDF2-SHA256（100000 轮、独立随机盐、版本前缀），登录校验旧 SHA-256 哈希并当场升级，不锁门
- F05 已修复：新增统一出站策略（协议/端口/环回/私网/链路本地/元数据/内网后缀，重定向逐跳校验），覆盖 RSS 抓取（含 RSSHub）、监控 HTTP/TCP/API 探测、通用 Webhook
- F06 已修复：TG 指令主体改用 from.id，与 chatId 一同判定 owner，群聊成员不共享 owner，按成员 from.id 绑定档位，私聊绑定接收人行为不变

## 回归测试

- tests/security-owner.test.ts、tests/security-sessions.test.ts、tests/password-hash.test.ts、tests/outbound-policy.test.ts、tests/tg-group-identity.test.ts
- 更新 tests/github-bind.test.ts、tests/tg-commands.test.ts、tests/tg-commands-sim.test.ts 及受出站策略影响的推送测试

## 验收

- tsc --noEmit 0 错误；pnpm build 通过；vitest 42 文件 568 用例全部通过
- 本地实测（本地 D1 + dev server）：第二个注册被拒（403 注册已关闭）、非所有者读/发 MCP 密钥与改设置/解绑 GitHub 均 403 且自有渠道访问不受影响、会话记录撤销后 channels/endpoints/mcp-keys/settings/weixin login 全部 401 且控制台页重定向、旧 SHA-256 哈希登录成功并当场升级为 PBKDF2、所有者可正常续登、群成员指令不获 owner（全局静默未写入）而绑定私聊正常执行、监控私网/元数据/敏感端口目标被拒且公网探测正常

## 备注

- lib/outbound.ts 提供 OUTBOUND_ALLOW_PRIVATE 开关仅供本地开发与测试使用，生产环境不设置即全程拦截
- middleware.ts 仍保留原始 auth() 做未登录粗拦截，敏感入口的撤销校验全部在路由与页面守卫完成
- 未合 main、未部署、未写生产 D1

BATCH1 DONE
