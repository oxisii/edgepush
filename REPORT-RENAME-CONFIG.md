# REPORT-RENAME-CONFIG：OnPush 资源改名代码配置（edgepush → onpush）

分支 `chore/rename-onpush-resources`，基底 origin/main e46180d。只做代码配置改名，未合并 PR、未部署、未动 Cloudflare 资源与仓库 secrets。

## 改动文件

- `.github/workflows/deploy.yml`：回落默认值 `edgepush` → `onpush`（含注释）；job env 增加 `AUTH_URL: ${{ secrets.AUTH_URL }}`
- `scripts/deploy.ts`：`dbName`/`projectName` 默认值 → `onpush`；顶部注释改为生产 Worker/D1 名 `onpush`；`writeEnvFile` 增加 `AUTH_URL` 条件写入（与 RSSHUB 两个变量同款写法）
- `wrangler.example.jsonc`：`name`、`d1_databases[0].database_name`、`services[0].service` → `onpush`；`database_id` → `0959f531-11df-49aa-bcd8-50e975ac9faa`
- `package.json`：`db:migrate-local` 里 `edgepush` → `onpush`
- `Dockerfile`：启动脚本 `wrangler d1 migrations apply edgepush --local` → `onpush`
- `lib/channels/test-payload.ts`：Webhook 测试体 `source: "edgepush"` → `"onpush"`
- `tests/channel-test-payload.test.ts`：对应断言同步为 `source: "onpush"`
- `README.md`：第 50 行默认库名、第 107/108 行 `D1_DATABASE_NAME`/`PROJECT_NAME` 默认值 → `onpush`

DO 类名 CmccGateway/QqGateway 未改。

## grep 残留结果

全仓 `grep -rni edgepush`（排除 `node_modules`、`.git`）：除 `REPORT-*.md` 历史报告外无残留（历史报告按要求未改）；`.git` 内仅剩工作树 gitdir 指针，非跟踪文件。

## 验证结果

- `tsc --noEmit`：0 错误
- `vitest run`：16 文件 / 226 测试全部通过
- `next build`：通过
- 工作树 `node_modules` 原为指向主 checkout 的符号链接，已按铁律改为 `cp -al` 硬链接克隆（gitignore，不入提交）

## 备注

合并本 PR 会触发部署到 onpush，须等协调员完成域名/cron 切换后再合。仓库 secret `AUTH_URL` 由协调员另行设置。

DONE
