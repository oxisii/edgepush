# wrangler 配置名残留清理报告

基线 origin/main `8c62af5` → 分支 `chore/wrangler-name-onpush`。

结论先说：仓库里已经没有任何需要改的 `edgepush` 残留，本轮**代码零改动**，只新增本报告。真正的残留是主 checkout 里 12 月 10 日生成的未跟踪 `wrangler.jsonc`，它不在版本控制内，工作树无法提交。

## 一、逐条复核

| 预检结论 | 复核方式 | 结果 |
|---|---|---|
| 仓库无 `wrangler.jsonc` | `ls wrangler.jsonc` + `.gitignore:51` | 成立：文件不存在，`wrangler.json`/`wrangler.jsonc` 均在 `.gitignore`（第 50、51 行），是部署时生成物 |
| 模板 name/database_name 已是 onpush | `cat wrangler.example.jsonc` | 成立：`name` = `onpush`、`d1_databases[0].database_name` = `onpush`、`services[0].service` = `onpush`，与 `package.json` 里 `"name": "onpush"` 一致 |
| 模板 database_id 为 0959f531… | 同上 | 成立：`0959f531-11df-49aa-bcd8-50e975ac9faa`，且自 `85bb16b`（资源名改 onpush）以来未再变动 |
| 部署管线默认 onpush | `scripts/deploy.ts` | 成立：`D1_DATABASE_NAME`、`PROJECT_NAME` 默认值都是 `onpush`；`setupWranglerConfig()` 从模板生成 `wrangler.jsonc` 并覆盖 `name`、`account_id`、`d1_databases[0].database_name`、`services[0].service`；`checkAndCreateDatabase()` 再按库名查到 uuid 回写 `database_id` |
| workflow fallback 是 onpush | `.github/workflows/deploy.yml` | 成立：`Resolve Worker and D1 names` 步骤在仓库机密为空时写 `D1_DATABASE_NAME=onpush`、`PROJECT_NAME=onpush`，与 deploy.ts 默认值同向 |
| 覆盖值与模板值一致、无冲突 | 逐字段比对 | 成立：三项覆盖值（`name`/`database_name`/`service`）与模板当前值完全相同，覆盖是幂等的；`database_id` 由管线按库名回填，模板值即为生产 onpush 库 uuid，不会指向别的库。cron 段由管线按 `CRON_INTERVAL_MINUTES` 归一为单条表达式，模板保留两条触发器不构成冲突 |

database_id 的独立核对口径：本机没有可用的 Cloudflare 令牌（`~/.config/.wrangler` 下只有日志与 metrics，无 OAuth 凭据），无法在本工作树内再调一次 API。可用的交叉证据是——旧 edgepush 库 uuid 为 `ed9f1704-4d1e-4c49-b807-64c9450b3fff`（见本地 wrangler 日志与主 checkout 的旧配置），模板里的 `0959f531-11df-49aa-bcd8-50e975ac9faa` 与之不同，仓库全文也搜不到 `ed9f1704`。生产 onpush 库的 uuid 与模板一致这一条来自协调员的 API 核对，本轮未重做 API 查询。

## 二、grep 结果

```
git grep -il edgepush HEAD -- .          → 23 个文件，全部是 REPORT-*.md 历史报告
同上结果剔除 REPORT-*                     → 0
grep -ril edgepush（工作树，排除 .git/node_modules/.next/.open-next） → 同 23 个历史报告，0 个非报告文件
git grep -il ed9f1704 HEAD -- .          → 0（旧库 uuid 不在仓库里）
```

代码、脚本、README、`package.json`、workflow、`next.config.ts`、`.dev.vars.example` 均无 `edgepush`。

## 三、生成 wrangler.jsonc 与本地冒烟

按 `scripts/deploy.ts` 的 `setupWranglerConfig()` 同法生成（模板读入后套用 `name` / `account_id` / `d1_databases[0].database_name` / `services[0].service` 四项覆盖，默认值取管线默认）。因为覆盖值与模板当前值相同，生成结果逐字节等同 `wrangler.example.jsonc`：

- `name` = `onpush`
- `d1_databases[0]`：`database_name` = `onpush`，`database_id` = `0959f531-11df-49aa-bcd8-50e975ac9faa`，`migrations_dir` = `./drizzle`
- `services[0].service` = `onpush`，`triggers.crons` = 模板原两条
- 该文件被 `.gitignore:51` 覆盖，`git status` 干净，未提交

本地验证（只对本地库，无任何远端操作）：

| 步骤 | 结果 |
|---|---|
| `pnpm exec wrangler d1 migrations apply onpush --local` | 通过：0000–0020 共 21 个迁移全部 ✅，本地库 `sqlite_master` 表数 21 |
| 本地库归属 | `.wrangler/state/v3/d1/…` 由 `d1 execute onpush --local` 命中，未产生以 edgepush 命名的库 |
| `pnpm dev` 启动 | `Ready in 2.4s`，`Environments: .env`，wrangler 平台代理读取的即新生成的 `wrangler.jsonc` |
| `GET /login` | 200，`<title>登录 - OnPush</title>`，页面含「欢迎回来 / 用户名 / 密码 / 登录」 |
| `GET /status` | 200，页面含「状态 / 监控 / 暂无」，该页经 `getStatusPageData(db)` 真读本地 D1 |
| `GET /bark/ping` | 200，`{"code":200,"message":"pong","timestamp":1797069526149}` |
| `GET /` | 302 → `/login`（无会话时正确分流） |
| dev 日志 | 无 error、无 500；仅模板自带的两条 Durable Object 本地开发告警（WebSocket 网关类在 Next dev 下不导出），与本次改名无关 |
| 结束进程 | dev 已停止，工作树无残留 `next dev` 进程 |

本地环境补充：`.dev.vars` 只在 Worker 绑定层生效，middleware 跑在 edge runtime、读 `process.env`，只写 `.dev.vars` 会得到 `MissingSecret`；把 `AUTH_SECRET` 放进 Next 会加载的 `.env` 后一切正常。这两个文件都在 `.gitignore`（第 49、37 行），是本地临时产物，未提交，也没有对仓库配置做任何改动。

## 四、验证

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型 | `pnpm exec tsc --noEmit` | exit 0，0 行输出 |
| 构建 | `pnpm build`（next build） | exit 0，全部路由正常产出（`/login` 静态、`/status` 动态等） |
| 测试 | `pnpm test`（vitest run） | exit 0，17 个文件 / 241 个用例全通过 |

vitest 日志里的 `WebhookChannel.sendMessage … bad port` 是用例刻意打非法端口触发的负向分支，不是失败。

## 五、边界与未做项

- 未合 main、未部署、未跑 `opennextjs-cloudflare build/deploy`，合并与部署留给协调员。
- 未连生产 D1、未执行远端迁移、未发任何真实渠道推送；本地迁移只写 `.wrangler/state`。
- 未触碰主 checkout `/data/workspace/edgepush`：仅只读查看了它的 `wrangler.jsonc` 用于取证（`name`/`database_name` 为 edgepush、`database_id` 为旧库 `ed9f1704…`），未改分支、未改文件。该文件删掉或按新模板重生成即可，属于协调员处理范围。
- 仓库侧零改动是有意为之：模板与管线的名字、库名、库 id 都已经是 onpush，动它们只会引入无谓 diff。

DONE
