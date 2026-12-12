# REPORT-TESTS：OnPush 追踪与 MCP 测试补强

分支：`test/following-mcp-coverage`（基底 origin/main 2c31b85）
范围：`lib/following` 与 `lib/mcp/tools` 补 vitest 用例；零行为变更，只加测试文件，未改任何产品代码。

## 基线与结果

- 基线：17 个测试文件、242 个用例，全部通过
- 完工：21 个测试文件、271 个用例，全部通过（净增 29 个用例，原有用例一个不删）
- `tsc --noEmit`：0 错误；`pnpm build`：通过

## 新增用例与覆盖点

| 新文件 | 用例数 | 覆盖点 |
| --- | --- | --- |
| `tests/following-source-rss.test.ts` | 8 | 源计算：rss 直接订阅地址直接存、贴首页自动发现 `<link rel="alternate">`（相对地址解析）、页面无订阅报 no-feed-found、发现地址 404 透传 not-found、非 http/https 校验阶段拦截且不发请求；RSSHub 三类来源字段 join/split 拼拆与空位对齐 |
| `tests/following-dedup.test.ts` | 8 | 条目去重：创建时记已见、首轮不推旧条；新条目只推一次、第二轮不重复；notify=false 记已见不推送；304 条件请求不产生新条目；GitHub 预发布默认跳过且记已见、includePrerelease=true 时推送；404 标 invalid；连续 5 次失败自动 paused |
| `tests/mcp-tiers.test.ts` | 3 | 两档权限门槛：push 档只注册 send_push / list_channels / list_monitors / get_monitor_status，不含任何关注、接口、写操作工具；full 档全量且完整包含 push 档 |
| `tests/mcp-sanitize.test.ts` | 10 | `?key=` 脱敏：删 key 保留其余参数与顺序、key 为唯一参数时整段查询串移除、编码后的 key 也能删、无 key 原样返回、RSSHub 路由路径原样返回；sanitizeFollowingRow 行级脱敏；maskUrl webhook 只留 origin |

类型识别（type-label 口径：按存储 type/rsshubTarget 精简显示、存为 RSS 的老条目显示 RSS）与 RSSHub 路由拼接已有 `tests/following-type-label.test.ts`、`tests/rsshub.test.ts` 全量覆盖，本次未重复添加。

## 发现的疑似 bug

无。本次新增用例全部贴合现有行为通过，未发现需要改行为的真实 bug。

## 验证命令

- `npx vitest run`：21 files / 271 tests passed
- `npx tsc --noEmit`：0 errors
- `pnpm build`：通过

DONE
