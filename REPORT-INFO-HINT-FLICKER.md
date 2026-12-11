# REPORT-INFO-HINT-FLICKER — OnPush ⓘ 提示浮窗防抖

分支：`fix/info-hint-flicker`（基底最新 origin/main `641df0f`），提交 `30614f1`，已 push 到 GitHub。
改动文件：仅 `components/shell/info-hint.tsx`（75+/9-），共用 popover 样式未动，各面板文案与 ⓘ 位置未动。

## 问题复现（修复前，真浏览器）

本地起 `next dev --turbopack`（端口 3100），用 Playwright 驱动系统 Chromium 154 访问临时测试页（仅工作树内、未提交，事后已删除）。在 ⓘ 按钮底边 1px 内与按钮外 2px（间隙内）之间以 60ms/200ms 节奏来回移动 12 轮：

- 浮窗状态转换 26 次（13 次 open↔closed 循环）
- 开启动画（fade/zoom）重播 25 次

即简报所述“微动反复重新弹出”。

## 改了什么

`components/shell/info-hint.tsx` 内部状态机调整，API 与渲染结构不变：

1. **悬停意图延迟打开**：`onMouseEnter` 后 120ms 才 `setOpen(true)`，快速路过（实测按钮内停留 16–17ms）不打开。
2. **延迟关闭**：`onMouseLeave` 后 250ms 才关闭（原 140ms），覆盖触发器与浮窗之间 4px 间隙（`sideOffset=4`）的穿越，也吸收边缘微动的 enter/leave 抖动。未加物理 pointer 桥，实测 250ms 关闭延迟足以无缝穿越间隙（见 C）。
3. **已打开时不再重复触发**：`holdOpen` 在 `open` 已 true 时直接返回，开启动画不重播。
4. **防 Radix 焦点回还误重开**（实测发现的隐蔽循环）：Radix 非模态 Popover 关闭时会把焦点 `triggerRef.focus()` 交还触发器，原 `onFocus` 会立即重新打开。用 `skipNextFocus` 标志在每次关闭时置位，下一次 focus 消费掉并跳过。
5. **焦点打开改为仅键盘**：`onFocus` 仅当 `:focus-visible` 成立时才打开，鼠标/触屏点按统一走 Radix 的 click 切换，避免“焦点先开、click 再关”的双重触发。
6. **浮窗内焦点移动不关闭**：`onBlur` 检查 `relatedTarget`，焦点在触发器与浮窗内容之间移动时不触发关闭。

## 怎么验证的

静态验收（工作树内执行）：

- `node_modules/.bin/tsc --noEmit` → 0 错误（exit 0）
- `pnpm test`（vitest run）→ 9 文件 135 个测试全部通过
- `pnpm build` → `BUILD_EXIT=0` 通过

真浏览器实测（Playwright + /usr/bin/chromium 154，headless，视口 1280×800 与移动端 390×844 hasTouch；页面为临时测试页渲染同一 `InfoHint` 组件，`data-state` 变迁用 MutationObserver 记录，开启动画重播用 `animationstart` 计数）：

| 场景 | 结果 |
|---|---|
| A 悬停 ⓘ | 148ms 后打开（120ms 意图延迟 + 渲染开销） |
| B 打开后按钮边缘微动 15 轮（内 50ms/外 100ms） | 状态转换 0 次、开启动画重播 0 次、浮窗保持 open |
| C 从按钮移入浮窗内容（穿越 4px 间隙） | 保持 open |
| D 鼠标移开 | 267ms 后正常关闭 |
| E 快速路过按钮（按钮内停留 16ms） | 不打开（absent） |
| F 桌面点按开关 | 悬停打开 → 点按关闭（absent）→ 再点打开（open） |
| G 移动宽度（390px，hasTouch）点按 | 第一次 tap 打开，第二次 tap 关闭 |
| 键盘 Tab 聚焦 ⓘ / Escape | Tab 打开，Escape 关闭且不假重开 |

## 未解决的缺口

- 无头 Chromium 下合成鼠标事件偶发会给按钮带 focus，与真实桌面浏览器行为略有差异；已用 `:focus-visible` + `skipNextFocus` 双保险，实测全部场景通过。
- 未在真实触屏设备（iOS Safari）上实机测试，移动端点按路径在 Playwright 模拟触屏下通过。

DONE
