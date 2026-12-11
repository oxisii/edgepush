# REPORT-RENAME-RESOURCES：Worker 与 D1 彻底改名（edgepush → onpush）

2026-12-12 02:01 Roye 下令用空余位置把 OnPush 改名彻底做了。OXI SI 账号内 Worker 与 D1 均已从 edgepush 改名为 onpush，旧资源已删，账号清单无 edgepush 残留。

## 数据迁移核对

- 新建 D1 `onpush`（0959f531-11df-49aa-bcd8-50e975ac9faa），旧库 edgepush 全量导出导入；演练复制与切换窗口最终复制各做一遍，逐表核对 19 张表行数全部一致（channels 7、endpoints 6、endpoint_channels 7、followings 5、following_items 121、following_channels 5、mcp_keys 1、push_history 18、app_settings 6、d1_migrations 21、user 1、rsshub_settings 1，其余为空表）
- 官方 D1 import 接口对本库 dump 报错（following_items 先于 followings 建表、FK 立即校验），改走 query API 分阶段执行：建表 → 插入重试 → 索引 → sqlite_sequence；dump 文件只留在 hwsg 临时目录，迁移后已删
- 切换窗口：停旧 cron 后做最终复制，复制后立即切域名，窗口内旧库 push_history 增量为 0，无数据丢失；18:25 一次 cron tick 因切换跳过，18:35 tick 在新 Worker 上正常执行全部任务
- DO 状态不迁移：CMCC7720 与 TIM.Ana 接收人均已固定填在通道配置（chat_id），新库读回确认；CMCC 重试队列无待发（历史 18 条全成功）；QQ msg_seq 计数器归零，去重窗口 5 分钟，实际影响可忽略；CMCC inbox 不随迁（控制台不展示）

## 资源与管线

- Worker `onpush`（workers.dev：onpush.oxis.workers.dev），域名 push.outtw.com 与 cron `*/5 * * * *` 均在新 Worker；账号 cron 仍 5/5
- secrets 8 个与旧 Worker 一致：AUTH_SECRET、AUTH_GITHUB_ID、AUTH_GITHUB_SECRET、AUTH_URL、CRON_INTERVAL_MINUTES、DISABLE_REGISTER、RSSHUB_BASE_URL、RSSHUB_ACCESS_KEY；其中 AUTH_URL 原为手动设置、不在管线内，本次纳入管线（仓库 secret AUTH_URL=https://push.outtw.com，deploy.yml 与 scripts/deploy.ts 同步），以后部署自动注入
- 仓库 secrets PROJECT_NAME、D1_DATABASE_NAME 已改为 onpush；代码默认值同步改 onpush（PR #62，main eb8f8b7，部署 run 48847203601 成功）；先手动触发部署建新 Worker 验证，再切域名/cron，最后合 PR 让管线接管
- 旧 Worker edgepush 与旧 D1 edgepush 已删除；账号 D1 回到 9/10；DO 命名空间 CmccGateway/QqGateway 只剩 onpush 名下
- 全仓 grep edgepush：除 REPORT-*.md 历史报告外无残留；Webhook 测试体 source 同步改为 onpush

## 验证

- push.outtw.com：/ 302、/login 200、/status 200、/bark/ping 与 /bark/healthz 200、MCP 无效 key 401
- 新库读回：接口 6 个、通道 7 个且 CMCC/QQ 接收人固定值在位
- cron：18:35 tick 后 app_settings 六个 task_last_run 全部推进，追踪完成检查
- 通道实发未主动测（不往手机发测试推送），请在控制台对 CMCC7720 与 TIM.Ana 各点一次「测试」确认

DONE
