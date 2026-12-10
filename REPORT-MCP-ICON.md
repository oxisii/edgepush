# MCP 密钥侧栏图标替换报告

分支：`fix/mcp-icon`，工作树 `/data/workspace/onpush-mcp-icon`，基底 `origin/main` @ `4a27fd3`（开工时 fetch 核实即为最新，无需 rebase）。

## 结论

侧栏「系统 → MCP 密钥」（`/mcp-keys`）的图标由 Keyline `Bot`（机器人）换成 Keyline `KeyRound`（钥匙），与「密钥」二字对应。全站仅此一处引用，已同步替换。

## 选型

候选按 Keyline stroke / rounded 取官方 SVG，在 16px（侧栏 `.shell-nav-icon` 实际渲染尺寸）与 24px 下做过一轮同屏对比：`key-round`、`key`、`key-square`、`plug`、`blocks`、`server`、`link-2`、`puzzle`、`lock`、`keyboard-lock`。

- `key-round`：16px 下钥匙的环孔、齿杆与台阶层级都能分辨，线条重量与相邻的 `bell-ring`、`webhook` 一致，正是「密钥」的直接语义 → **选用**。
- `key`：语义同样准确，但整体偏小偏细，在 16px 里视觉重量明显轻于同组图标。
- `plug` / `blocks` / `server`：能表达 MCP 连接，但不像「密钥」，且 `blocks` 与接口的 `braces` 在折叠态易混。按简报首选原则未采用。

## 改动

| 文件 | 改动 |
|---|---|
| `components/keyline-icons.tsx` | `Bot` 组件替换为 `KeyRound`，取自 Keyline 官方 `stroke`/`regular`（24×24、`strokeWidth={2}`、`strokeLinecap/join="round"`、`stroke="currentColor"`），与文件内既有 14 个图标写法一致；未装整包，`package.json` / `pnpm-lock.yaml` 零改动 |
| `components/shell/nav.ts` | 导入 `Bot` → `KeyRound`（保持字母序），`mcp-keys` 项 `icon` 改为 `KeyRound` |

导航结构、分组、标签、路由、其他图标、`app-shell.tsx` 均未改；未新增注释。

## 验收

- `tsc --noEmit`：0 错误（exit 0）。
- `pnpm build`（next 15.5.27 生产构建）：通过，26 条路由全部生成，`/mcp-keys` 正常。
- 本地 dev（`http://127.0.0.1:3210`，Playwright Chromium，登录后实测 `/mcp-keys`），14 项检查全 PASS：
  - 展开态侧栏 248px：`[data-nav-key="mcp-keys"]` 的 svg 为 16×16、`viewBox="0 0 24 24"`、`stroke-width="2"`、`stroke` 跟随 currentColor，path 起点与 Keyline `key-round` 一致；页面无横向溢出（scrollWidth 差 0）。
  - 折叠态 64px：同上，图标 16×16、可见，无溢出，折叠态只有图标不拥挤。
  - 移动端 390px 抽屉：抽屉打开后图标 16×16 可见（left=24），标签「MCP 密钥」完整，页面无横向溢出。
  - 截图留存（3× DPR）：`/tmp/onpush-mcp-icon-shots/` 下 `sidebar-expanded-248.png`、`sidebar-collapsed-64.png`、`mobile-drawer-390.png`、`nav-item-expanded.png`、`nav-item-collapsed.png`、`nav-item-mobile.png`。
- 本项目无深色主题（`colorScheme: dark` 渲染与浅色一致），故未单独出深色图。

## 合并与部署

- PR：https://github.com/oxisii/onpush/pull/19，合入 main 为 `f45e3e3`（rebase 到最新 main `f5a038b` 后合并，无冲突）。
- GitHub Actions「Deploy」run `48554069505`：success（Typecheck and build + Deploy via scripts/deploy.ts 全绿），对应提交即 `6b859ac` / merge `f45e3e3`。
- 线上 `https://push.outtw.com`：`/` 302 → `/login` 200，`/status` 200，浏览器控制台 0 error（Playwright 实测，截图 `/tmp/onpush-mcp-icon-shots/prod-login.png`、`prod-status.png`）。

## 未做的验证（如实记录）

- **线上侧栏视觉复验**：`push.outtw.com` 的控制台页需要登录，本线没有 Roye 的生产账号，也没有 Cloudflare 凭证（`wrangler whoami` 未登录、无 `CMCC_API_KEY`），因此没有在生产环境登录后目视确认侧栏图标。替代证据：部署 run 成功对应本次合并提交、本地 `next build` 生产构建产物含 `key-round` 路径、本地 dev 三档截图。线上已公开的 chunk 文件名由 CI 的 OpenNext 构建生成，与本地产物哈希不一致，无法用「按本地 chunk 名拉线上文件」的方式反查。
- **推一次 CMCC**：同样缺生产凭证（`CMCC_API_KEY` 存在 Cloudflare Worker secret / 每通道 key，本线拿不到），未做真实推送；也未在生产库注册测试账号（会写生产数据）。

DONE
