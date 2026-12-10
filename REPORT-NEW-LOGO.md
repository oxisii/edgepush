# 换新 Logo（光圈标记）

分支 `fix/onpush-new-logo`，基底 `origin/main` @ `f57be51`（MCP v1、接口合并都已合入，开工时 `git fetch` 后 `origin/main` 未再前进，`HEAD...origin/main` 为 0/0，无需 rebase）。只换图形标记，`OnPush` 字标、尺寸、布局、路由、其他 UI 均未动，未新增解释性注释，未出现「原 EdgePush」。

派活前磁盘：`/data` 88%、剩 2.4 GB；工作树 `node_modules` 仍是指向 `/data/workspace/edgepush/node_modules` 的符号链接，没有复制。

## 1. 素材

用户给的 PNG `/tmp/onpush-logo.png`：1024×1024、RGBA，图形内容紧贴 734×734 居中方框（145,145–878,878）。

- **透明通道已核实**：四角与正中心 alpha 均为 0，即真正的光圈形镂空，不是白底。边缘像素是 `(244,129,32,237)` 这类「纯橙 + 半透明」，没有向白色混色的描边，所以不存在白边/白色方块问题，不需要抠底。
- 配色：弧线 `#F48120`，右上角圆角方块 `#FAAD3F`。
- 没有用 PIL / ImageMagick（本机都没有），用 Python 标准库 `zlib` 解 PNG、按**预乘 alpha 的区域平均**缩到目标尺寸再用标准库重新编码 PNG，保证深色主题下边缘不发白。

产物：

| 文件 | 尺寸 | 用途 |
| --- | --- | --- |
| `public/onpush-logo.png` | 256×256（5.8 KB） | `Logo` / `LogoMark` 渲染的标记 |
| `app/icon.png` | 128×128（2.3 KB） | 浏览器标签 favicon |
| `app/apple-icon.png` | 180×180（3.2 KB） | iOS 主屏图标，沿用原 `apple-icon.svg` 的白底圆角盘，中间放新标记 |

`app/icon.svg`、`app/apple-icon.svg` 删除，按 Next.js 文件约定由同名 PNG 接管。

## 2. 组件

`components/brand/logo.tsx` 里两张手绘 SVG 换成同一份位图，保留原来「宽版槽 + 方形槽」由 CSS 切换的机制（`logo-wide` / `logo-square` 的显示/隐藏规则一处没改）：

- `LogoMark`（导出名不变）：`.logo-square`，28×28。
- `LogoWide`（原 `CloudflareMark`，仓库内无其他引用）：`.logo-wide`，非侧栏场景 24×24。
- 用 `next/image` 配 `unoptimized`：这个项目部署在 Workers（open-next），没有配置图片优化器，`unoptimized` 下就是直出原图，同时不触发 `@next/next/no-img-element` 警告。

## 3. CSS

只有一处必要改动，`app/globals.css`：

```diff
 .shell-brand .logo-wide {
-  width: 40px;
-  height: auto;
-  aspect-ratio: 48 / 29;
+  width: 28px;
+  height: 28px;
   flex: none;
 }
```

旧标记是 48:29 的横向云，新标记是正方形；不改这条会被 `aspect-ratio` 压扁成 40×24，正好是简报里禁止的「变形」。折叠轨、640–1023 图标轨、移动端抽屉、登录页、状态页、404 的其他规则一律未动。

## 4. 本地实测（`next dev`，端口 3200，Playwright + Chromium）

`next dev --turbopack` 在本工作树起不来（Turbopack 报 `Symlink node_modules is invalid, it points out of the filesystem root`，因为 node_modules 是符号链接），改用 webpack 的 `next dev` 验收。为了让 D1/鉴权在本地可用，建了本地 `wrangler.jsonc`、`.dev.vars`、`.env.local` 并跑了 14 个 D1 迁移，这些都是 gitignore 内的本地文件，未提交。

标记实测尺寸（`getBoundingClientRect`，比值 1 表示没有变形）：

| 场景 | 侧栏/容器 | 可见标记 | 宽高 | 比值 | 字标 |
| --- | --- | --- | --- | --- | --- |
| 桌面展开（1440） | 248px | `.logo-wide` | 28×28 | 1 | 显示 |
| 桌面折叠（1440） | 64px | `.logo-square` | 28×28 | 1 | 隐藏（1×1 裁剪） |
| 平板图标轨（768） | 64px | `.logo-square` | 28×28 | 1 | 隐藏 |
| 移动端抽屉（390） | 320px | `.logo-wide` | 28×28 | 1 | 显示 |
| 登录页 | — | `.logo-wide` | 24×24 | 1 | 显示 |
| 公开状态页页头 | — | `.logo-wide` | 24×24 | 1 | 显示 |

- 浅色、深色两套主题逐场景截图看过：侧栏、折叠栏、抽屉、登录页、状态页都是透明底上的橙标记，没有白底方块，边缘没有白边。
- 折叠轨里 28×28 正方形标记在 40×40 品牌按钮内居中，没有被挤压。
- 404 页也走 `Logo`，HTML 里是 `/onpush-logo.png`。
- favicon：页面头部产出 `<link rel="icon" href="/icon.png?…">` 与 `<link rel="apple-touch-icon" href="/apple-icon.png?…">`；`/icon.png`、`/apple-icon.png` 响应 200 且与仓库文件 md5 一致（`1daf2411…`、`905918c1…`），旧 `/icon.svg`、`/apple-icon.svg` 均 404。

## 5. 构建

- `npx tsc --noEmit`：0 错误。
- `npx next lint`：0 错误，`logo.tsx` 无警告。
- `pnpm build`：通过（22/22 静态页；路由表里出现 `/icon.png`、`/apple-icon.png`，不再有 `icon.svg`）。

两点环境说明，都不是这次改动引入的：

1. 共享的 `node_modules`（指向 `edgepush` 的旧检出）里缺 `vitest`，而 main 的 `package.json` 已声明它、`pnpm-lock.yaml` 里却没有它。这让 `tsc` 在 `tests/endpoint-merge.test.ts`、`vitest.config.ts` 上报 `Cannot find module 'vitest'`，`next build` 的预装步骤也会先报 `ERR_PNPM_IGNORED_BUILDS`。为了拿到干净的验收结果，我在共享 `node_modules` 里补装了 `vitest@5.1.2`（未改 `package.json`），随后把 `pnpm-lock.yaml` 恢复原样，本分支的 diff 只有 logo 相关文件。
2. 仓库里既有的 lint 警告（`lib/push.ts`、`lib/mcp/tools.ts` 等的 unused vars）未处理。

## 6. 验收结论

简报要求的六处（侧栏展开、侧栏折叠、移动端抽屉、登录页、状态页页头、浏览器标签图标）全部换到新标记，浅深两色均正常、无白底、无变形，`tsc` 与 `pnpm build` 通过。

DONE
