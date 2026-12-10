# Keyline Icons 侧栏图标替换报告

分支：`feat/keyline-sidebar-icons`，基底 `origin/main` @ `bfce83c`（PR #9 之后）。

## 结论

OnPush 侧栏导航图标已全部替换为 Keyline Icons（stroke 风格、rounded 圆角、24×24 网格、2px keyline），与 shadcn 默认盒子一致，渲染尺寸保持现状 16px（`.shell-nav-icon`），Logo（28×28 方形 mark）未动，状态页保持移出侧栏。

## 接入方式：CLI 复制单个图标（未装整包）

- 整包 `@keyline-icons/react`（3.4.0）解压后约 17.6 MB、19,800 个图标文件，本项目只用 14 个；装进依赖会带来庞大的 node_modules 与 lockfile 变更，产物经 tree-shaking 影响虽小，但依赖成本不划算。
- 采用官方 CLI `npx @keyline-icons/cli add <names> -s stroke -c regular` 取出用到的 14 个 SVG（stroke + regular 即 rounded），内联为一个带类型的模块 `components/keyline-icons.tsx`（`SVGProps<SVGSVGElement>`，`currentColor`，`strokeWidth={2}`，`strokeLinecap/join=round`）。
- 不新增任何依赖，`package.json` / `pnpm-lock.yaml` 零变化。

## 图标映射（全部 Keyline stroke / rounded）

| 侧栏入口 | 原 lucide 图标 | Keyline 图标 |
|---|---|---|
| 接口 `/endpoints` | Braces | `braces` |
| 接口组（保留位） | Boxes | `layer-boxes` |
| 推送历史（保留位） | ScrollText | `history` |
| 定时推送 `/schedules` | CalendarClock | `calendar-clock` |
| 监控 `/monitors` | MonitorCheck | `monitor-2-check` |
| 心跳 `/monitors/heartbeats` | Activity | `heart-pulse` |
| Webhook 集成 `/integrations` | Webhook | `webhook` |
| GitHub（保留位） | GitBranch | `git-branch` |
| Vercel（保留位） | Rocket | `rocket` |
| Stripe（保留位） | Wallet | `wallet` |
| Sentry（保留位） | ShieldAlert | `shield-alert` |
| 通知渠道 `/channels` | BellRing | `bell-ring` |
| 收起侧栏按钮 | PanelLeft | `panel-left` |
| 移动端菜单按钮 | Menu | `menu` |

改动文件：`components/keyline-icons.tsx`（新增）、`components/shell/nav.ts`（图标引用与类型 `LucideIcon` → `ComponentType<KeylineIconProps>`）、`components/shell/app-shell.tsx`（Menu/PanelLeft 改从 keyline 模块引入）。导航结构、路由、分组、保留位均未改；`user-nav.tsx` 的 LogOut 未动（该组件同时用于站点头部，不动其他页面）。

## 验收结果

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过（Next 15.5.27 生产构建成功）。
- Playwright（Chromium）+ 本地 dev 实测，登录后访问各控制台页面：
  - 展开态 248px：6 个导航入口，图标均 16×16、`viewBox="0 0 24 24"`、`stroke-width="2"`、`stroke="currentColor"`，全部可见，侧栏与页面无横向溢出（scrollWidth 差为 0）。
  - 折叠态 64px（`data-sidebar="collapsed"`）：同上，6 个图标正常渲染，无溢出。
  - 移动端 390px 抽屉（`data-nav="open"`）：同上，抽屉内 6 个图标正常，页面无横向溢出。
  - `/channels`、`/monitors`、`/monitors/heartbeats`、`/schedules`、`/integrations` 五个页面逐一检查，图标均正常、无缺字、不变形。
  - 截图留存：展开/折叠/移动抽屉三档。

DONE
