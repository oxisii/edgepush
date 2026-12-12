# REPORT-PROJECT-NAME：PROJECT_NAME 改由代码默认 onpush

2026-12-12 21:20 Roye 定 PROJECT_NAME 不该要设置、应跟随代码默认，同时保留可自定义 Worker 名。本轮把默认值收进代码，未设置或空值一律 onpush，设置了则覆盖

## 改动

- `scripts/deploy.ts`：新增 `DEFAULT_PROJECT_NAME = 'onpush'` 与 `resolveProjectName(value)`，先 trim，空串或纯空格回落默认；`projectName` 改走该函数，原有注释行已按原样恢复
- `tests/project-name.test.ts`：新增 5 个用例，覆盖未设置、空字符串、纯空格、自定义值、带空格自定义值

## 全链路核查（确认无变量时处处 onpush，无缺口，未改其他文件）

| 环节 | 现状 | 无变量时结果 |
|------|------|--------------|
| `scripts/deploy.ts` | `resolveProjectName(process.env.PROJECT_NAME)` | `onpush` |
| `wrangler.example.jsonc` | 模板 `name` / `services[0].service` / `d1_databases[0].database_name` 均为 `onpush`，部署脚本按 projectName 覆写 | `onpush` |
| `.github/workflows/deploy.yml` | 可选引用 `secrets.PROJECT_NAME`，为空时写入 `PROJECT_NAME=onpush`，空值不报错 | `onpush` |
| `README.md` | 环境变量表标注 `PROJECT_NAME` 非必需、未设置默认 `onpush`；D1 同口径 | 与代码一致 |

仓库内除上述文件仅在历史 `REPORT-*.md` 中出现 PROJECT_NAME 字样，无其他读取点

## 生成配置等价核对

用临时 vitest 脚本按不同环境调用 `setupWranglerConfig()`，读回生成的 `wrangler.jsonc`（脚本与临时产物已删）

```
UNSET::{"name":"onpush","service":"onpush","db":"onpush"}
CUSTOM::{"name":"my-worker","service":"my-worker","db":"onpush"}
EMPTY::{"name":"onpush","service":"onpush","db":"onpush"}
```

未设置与空值时 Worker 名与自引用 service 均为 onpush，设 `PROJECT_NAME=my-worker` 时两者同步为 my-worker，D1 名不受该变量影响

## 验收

以下均在 rebase 到最新 origin/main（9d82bb1）后的树上复跑，`scripts/deploy.ts` 与提交内容一致

- `pnpm exec tsc --noEmit`：0 错误（exit 0）
- `pnpm build`（next build）：exit 0，页面路由表正常产出
- `pnpm exec vitest run`：33 个文件、419 个用例全部通过，含新增 `tests/project-name.test.ts` 5 例
- 生成配置核对在上述最终树上重跑一次，输出同前，未做真实部署

## 未做（按分工留给协调员）

- 删除仓库机密与仓库变量 `PROJECT_NAME`，删后核对 workflow 无残留引用
- 合并 main 与部署验证（Worker 名 onpush、域名 push.outtw.com、绑定不变）

DONE
