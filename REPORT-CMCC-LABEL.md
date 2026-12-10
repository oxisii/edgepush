# CMCC 渠道显示名改为「中国移动新消息」

分支：`fix/cmcc-label`，基底 `origin/main` @ `45595b8`（含 PR #7 侧栏图标、PR #8 CMCC 通道）。

## 改了什么

只改用户可见的渠道名字，类型标识符、路由、API 字段、环境变量标识全部未动。

| 文件 | 位置 | 变更 |
| --- | --- | --- |
| `lib/channels/cmcc.ts` | :35 `label` | `中国移动 CMCC` → `中国移动新消息` |
| `README.md` | :3 渠道列表 | `中国移动 CMCC（新消息 ClawBot）` → `中国移动新消息（ClawBot）` |
| `README.md` | :65 小节 | `中国移动 CMCC 渠道：` → `中国移动新消息渠道：` |
| `README.md` | :134 致谢 | `中国移动 CMCC（新消息 ClawBot）` → `中国移动新消息（ClawBot）` |

README 两处的 `（新消息 ClawBot）` 括注同步收成 `（ClawBot）`：直接同名替换会得到「中国移动新消息（新消息 ClawBot）」，「新消息」重复。`CMCC_API_KEY`、`CMCC_DEFAULT_RECIPIENT`、`CMCC_GATEWAY` 等标识原样保留。

全仓复查 `grep -rn "中国移动 CMCC"`（排除 `node_modules`、`.git`）无命中；模板描述本来就是「通过中国移动新消息 ClawBot 发送……」，未改动。未加注释，未写「原 EdgePush」。

## 验证

1. `tsc --noEmit`：0 错误。
2. `pnpm build`（Next.js 15.5.27）：通过，`EXIT=0`；产物里 grep 到 `中国移动新消息`，`中国移动 CMCC` 0 命中。
3. 本地 dev 登录态实测（`next dev` :3210 + 本地 D1 + 注册 `cmccverify2` 登录，Playwright 驱动 Chromium）：
   - 通知渠道页 `/channels`：「新建」类型下拉包含 `中国移动新消息`，不再有 `中国移动 CMCC`。
   - 建了一条 `type: cmcc` 的通道后，通知渠道表格「类型」列显示 `中国移动新消息`。
   - 该通道编辑弹窗：类型显示 `中国移动新消息`，CMCC 区块标题 `中国移动新消息 ClawBot`，仍无 API key 输入框（`CMCC_API_KEY` 只走 Worker Secret），提示文案为「尚未检测到全局 CMCC_API_KEY……」。

## 备注

- 工作树的 `node_modules` 是软链到 `/data/workspace/edgepush/node_modules`，未重装、未改动该目录。`next dev --turbopack` 会因该软链报 `Symlink node_modules is invalid, it points out of the filesystem root`；验证时改用 webpack 版 `next dev`，`pnpm build` 不受影响。
- 验证用的 `.env.local`、`.dev.vars`、`wrangler.jsonc`、`.next`、`.wrangler` 均为本地临时产物，已删除，均在 `.gitignore` 内。
- 未合 main、未部署、未触碰生产；集成留给协调员的完成检查。

DONE
