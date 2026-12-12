# REPORT-SETTINGS-LAYOUT

## 改动

- 新增 `app/(console)/settings/settings-layout.tsx`：`SettingsSection`（节标题 + ⓘ 说明 + 面板）与 `SettingsRow`（标签左控件右，移动端自动上下堆叠），后续新增设置项只需往对应节加一行
- `settings-manager.tsx` 按主题分四节：通用（时区、AI 识别自然语言指令）、摘要与报告（每日摘要时间、每周报告开关/星期/时间/目标通道）、任务频率（全部计划任务间隔）、数据保留（推送历史保留天数）；节说明与行说明全部折进 ⓘ 悬浮提示
- 细节对齐全站控件规格：select/输入框统一 `h-9 rounded-md border-kumo-hairline bg-card`（沿用 ui 组件默认值），开关、按钮不变；行高、间距、标签与控件排布全页统一一种规格
- 只动布局与样式，设置项语义、默认值、保存逻辑未改

## 验收

- `tsc --noEmit` 0 错误
- `pnpm build` 通过
- `vitest run` 全量通过（rebase 到含时区线的 main 后协调员复验 360 通过）
- 真浏览器（Chromium headless + CDP）设置页截图自查，存放于工作树外 /tmp/shots/：
  - /tmp/shots/settings-desktop-light.png（1280px 浅色）
  - /tmp/shots/settings-desktop-dark.png（1280px 深色）
  - /tmp/shots/settings-mobile-390-light.png（390px 浅色）
  - /tmp/shots/settings-mobile-390-dark.png（390px 深色）
- 390px 下 `scrollWidth === innerWidth === 390`，无横向溢出，控件不挤压；深浅色面板、边框、控件均协调

## 备注

- 本地 dev 密钥（`.env`、本地 `wrangler.jsonc`、`.wrangler`）仅用于本地截图，均在 .gitignore 内，未提交
- 合并前 rebase 到含时区线的 main，时区选择已归入通用节，摘要/每周报告提示改为按设置时区判断

DONE
