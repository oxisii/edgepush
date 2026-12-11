# REPORT-REMOVE-X-TARGET：下掉追踪里的 X 目标

分支 `fix/following-remove-x-target`，工作树 `/data/workspace/onpush-following-remove-x`，基底 `origin/main` @ `f9ba05b`（与简报一致，未 rebase 到更新的提交，fetch 后 origin/main 仍为该提交）。

## 改了什么

| 文件 | 改动 |
| --- | --- |
| `lib/db/schema/followings.ts` | `RSSHUB_TARGETS` 由 `["telegram","x","youtube"]` 收窄为 `["telegram","youtube"]`，`RssHubTarget` 随之收窄 |
| `lib/following/rsshub.ts` | 删 `parseXUser`、`X_USERNAME_RE`、`RSSHUB_TARGET_LABELS.x`；`rsshubRoute` 去掉 `case "x"` |
| `app/api/followings/route.ts` | `createSchema.rsshubTarget` 的 `z.enum(RSSHUB_TARGETS)` 随常量收窄（提交 `x` → 400）；注释同步 |
| `app/api/followings/[id]/route.ts` | `patchSchema.rsshubTarget` 同上，无需改代码（共用常量） |
| `app/(console)/following/following-manager.tsx` | `RSSHUB_FORM_TYPES` 去掉 `x`；类型下拉删「X 用户」项；`SOURCE_PLACEHOLDER.x` 删除；未配置提示「三个目标」→「两个目标」 |
| `lib/following/type-label.ts` | 删 `PLATFORM_LABELS.x` 与 `/twitter/user/` → `x` 识别（死代码） |
| `lib/following/source.ts` | 仅接口注释同步为 `telegram / youtube` |
| `tests/rsshub.test.ts`、`tests/following-type-label.test.ts` | 删 X 相关用例（含 `buildRsshubUrl` 密钥用例改用 telegram 路由），其余保留 |

`computeFollowingSource` 本身没有 `/twitter/user/:id` 字面量：它调用 `rsshubRoute(target, source)`，路由映射在 `rsshub.ts`，所以在该函数所在模块删的。GitHub、纯 RSS、RSSHub 实例地址、`RSSHUB_BASE_URL` / `RSSHUB_ACCESS_KEY` 注入全未动。无数据迁移：`rsshub_target` 是 text 列，D1 无枚举约束（`drizzle/0017`），库中 `rsshub_target='x'` 为 0 行。

## 验证

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过（exit 0，包含 `/following` 路由）。
- `pnpm test`（vitest 全量）：11 文件 / 151 用例全绿。
- 构建产物 `app/(console)/following/page-*.js` 内下拉项恰好两条：`Telegram 频道`、`YouTube 频道`；全文无「X 用户」、无 `value:"x"`；`RSSHUB_FORM_TYPES` 落地为 `["telegram","youtube"]`。
- 本地 dev（next dev --turbopack，`:3100`）+ 本地 D1（wrangler `--local`，0017/0018 已应用）+ 本地 RSSHub 桩（`:1200`，模拟实例出 RSS）实测：
  1. 两条老关注（`type=rss`、`rsshub_target` 为空、源地址走 `/telegram/channel/...`）在 `/following` 服务端渲染里类型列均为 `Telegram`。
  2. `POST /api/followings` 带 `rsshubTarget:"x"` → `400 {"error":"Invalid enum value. Expected 'telegram' | 'youtube', received 'x'"}`；`PATCH` 同 payload 同样 400。
  3. `POST` `rsshubTarget:"youtube"`、`source:"@Google"` → `201`，落库 `sourceUrl=/youtube/user/Google`、`rsshubTarget=youtube`，初始条目 1 条。
  4. 同轮 `rsshubTarget:"telegram"` 仍然 `201`（`/telegram/channel/durov`），`/api/followings/rsshub-test` 返回 `{"ok":true}`。dev 日志除 punycode deprecation 外无报错。

## 需要知道的

- YouTube 新建这一步是对**本地 RSSHub 桩**跑的：本机没有 `RSSHUB_ACCESS_KEY`（仓库机密，本地 `.dev.vars` 与主 checkout 都没有），直连 `rss.outtw.com` 的 `/healthz` 与 `/youtube/user/@Google` 都是 403。代码路径（取配置 → 拼路由 → 带密钥拼地址 → 拉首屏 → 落库）与线上同一套，只是实例换成本地；真实实例的连通性要等合并部署后由协调员验。
- 本地环境文件 `.dev.vars` / `.env.local` / `wrangler.jsonc` 都是 gitignore 的临时物，未提交；`pnpm build` 自动生成的占位 `pnpm-workspace.yaml` 已删，未进提交。
- `lib/following/name.ts` 里 `twitter|x` 的尾部平台标记剥离与 `Twitter @名字` 前缀剥离没动：简报只点名 `type-label.ts` 的死代码，这两处是通用的名字清洗，不产生 X 目标，留着不影响建关注。要一起清可另开一刀。
- 未合 main、未部署（协调员做）。`node_modules` 用 `cp -al` 从主 checkout 硬链接克隆，主 checkout 的分支与工作区未动。

DONE
