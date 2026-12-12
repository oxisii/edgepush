# REPORT-TIMEZONE

分支 `feat/timezone-setting`（基底 origin/main 995a01a）。本线交付系统设置可改的 IANA 时区基础设施与现有时刻逻辑的时区化；摘要/静默/每周报告等新时刻功能在另两条线开发，合并时按下文接线点接入共用工具。

## 实现

### 共用时区层 `lib/timezone.ts`（新）

纯函数 + app_settings 读写，服务端（Workers/Node）与客户端同构：

- 设置存取：`getTimezone(db)` / `setTimezone(db, tz)`，键 `app_settings.app_timezone`，默认 `Asia/Singapore`，非法值一律回落默认
- 校验：`isValidTimezone` / `normalizeTimezone`
- 活动时区（渲染用）：`setActiveTimezone` / `getActiveTimezone`，由 `TimezoneProvider` 注入，服务端渲染与客户端水合同值
- 显示：`formatZoneDate`（YYYY-MM-DD HH:mm）/ `formatZoneDateTime`（带秒）/ `formatWallInput`（datetime-local 值），`lib/utils.formatDate(date, tz?)` 收敛到 `formatZoneDate`，全站原有调用点不改签名即走用户时区
- 选择列表：`timezoneChoices()` 用 `Intl.supportedValuesOf("timeZone")`（418 个 IANA 区，环境不支持时回落内置 59 区常用表），标签形如 `Asia/Singapore (GMT+08:00)`；`gmtOffsetLabel` 仅展示用，换算不依赖固定偏移
- 墙钟换算（IANA 规则）：`zonedDateTimeToUtc(tz, "YYYY-MM-DDTHH:mm")` 用偏移迭代，振荡检测消歧；不存在时刻折叠到切换后（2026-03-08 02:30 NY → 03:30 EDT），歧义时刻取较早一次（2026-11-01 01:30 NY → EDT 05:30Z）
- 时刻推进：`addLocalDaysUtc`（本地日 +N 天保持墙钟、UTC 随偏移换算）、`nextDailyOccurrenceUtc`、`nextWeeklyOccurrenceUtc`
- 窗口判断：`minutesOfDayInZone` + `isInDailyWindow`（起点含终点不含，跨午夜自动回绕，起止相同视为零长度）
- 偏移：`getZoneOffsetMs` / `zoneParts`

### 渲染接线

- `components/providers/timezone-provider.tsx`（新）：console 布局读库后注入 `TimezoneProvider`，渲染期设置活动时区，SSR 与水合输出一致，零水合告警
- `app/(console)/layout.tsx`：读时区并包裹全部控制台页面
- `app/status/page.tsx`：公共页显式取时区传参
- `components/channel-form/qq-fields.tsx` / `cmcc-fields.tsx`：登录窗口时间从浏览器本地时区收敛到 `formatZoneDateTime`（用户时区）

### 设置 UI 与 API

- `app/api/settings/route.ts`：GET 返回 `timezone`，POST 接受 `timezone`（非法 400「时区格式非法」），写 `app_settings` 新键
- `app/(console)/settings/*`：新增「时区」面板，IANA 下拉含 GMT 偏移展示；保存后 `setActiveTimezone` + `router.refresh()`，全站即时切换

### 时刻解释（现有定时推送）

- `schedules-manager.tsx`：表单墙钟时间按用户时区解释（`zonedDateTimeToUtc`），默认值为用户时区下一分钟；落库仍为 UTC ISO，MCP 通道创建定时推送仍传 ISO UTC，不变
- `lib/schedules/run.ts`：每日重复从固定 `+24h` 改为 `addLocalDaysUtc(tz, fireAt, 1)`，跨夏令时保持本地含义；比较/存储全 UTC 不变

### 渠道测试消息

`lib/channels/test-payload.ts` 测试消息内的时间从写死 Asia/Singapore 改为按用户时区展示（web 与 MCP 的 test_channel 均传当前设置时区）。这是消息内容展示，不影响 MCP 协议字段。

## 单测 `tests/timezone.test.ts`（24 例）

- 时区存取：默认回落、非法回落、只写 app_settings 新键不动其它表（改时区数据不变）
- 显示格式化：默认/活动/显式时区、带秒、datetime-local、非法输入、GMT 偏移随夏令时季节变化
- 换算：SG +08:00、NY 夏令时切换前/不存在/歧义时刻、本地日推进跨夏令时（02:30 EST 次日 → 03:30 EDT）、每日/每周下次触发
- 跨午夜窗口：23:00–07:00 回绕、普通窗口边界、零长度、各时区当日分钟

## 验证

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`pnpm vitest run` 22 文件 295 例全过（含新 24 例）
- 本地 D1（wrangler --local，未触碰生产）实测：
  - 服务端渲染：fireAt `2026-12-13T02:00:00Z` 在 SG 显示 `2026-12-13 10:00`，切 `America/New_York` 后显示 `2026-12-12 21:00`，mcp-keys 与公共 /status 页同步变化，切回 SG 显示复原一致
  - 数据不变：切换前后 `/api/schedules` 返回的 `fireAt` 恒为 `2026-12-13T02:00:00.000Z`
  - 真实浏览器（headless Chromium，登录态）UI 全流程：设置页下拉 418 个时区带 GMT 偏移，选 NY 保存后触发器显示 `America/New_York (GMT-05:00)`，列表显示随之变化；改回 `Asia/Singapore (GMT+08:00)` 复原；控制台零错误零警告（无水合不一致）
  - 端到端触发换算：浏览器在定时推送表单输入 `2026-12-14 09:00`（SG），落库 `2026-12-14T01:00:00.000Z`
  - 视口：设置页 1280 与 390px（scrollWidth=clientWidth=390，无横向溢出）均正常
  - 非法时区 POST 返回 400

## 合并接线点（供协调员 rebase 后接线复验）

摘要时间线、事件订阅线新增的时刻逻辑一律调 `lib/timezone.ts`，运行入口先 `const tz = await getTimezone(db)`：

- 每日摘要时间（HH:mm）：`zonedDateTimeToUtc(tz, wall)` 算当日触发点，或 `nextDailyOccurrenceUtc(tz, hour, minute, after)` 取下次触发；巡检比较用 `minutesOfDayInZone(tz, now) === 目标分钟`（分钟粒度）或与换算后的 UTC 瞬时比较
- 静默时段起止（HH:mm–HH:mm）：`minutesOfDayInZone(tz, now)` 得当前本地分钟，`isInDailyWindow(nowMinutes, startMinutes, endMinutes)` 判断（跨午夜自动回绕，start==end 视为不静默；若需要「全天」请显式用开关布尔）
- 每周报告星期与时间：`nextWeeklyOccurrenceUtc(tz, weekday(0=周日)…6, hour, minute, after)` 取下次 UTC 触发点，存库建议存算好的 UTC ISO，或存 wall + 每次现算
- 展示层：新增页面直接用 `formatDate`（走活动时区，需在 console 布局下）或 `formatZoneDate(x, tz)`；RSC 页面显式传 `tz`
- 用户在设置页改时区后无需迁移：wall 时刻的本地含义不变，运行时用新时区现算 UTC 触发点即自动随之换算；已存的 UTC ISO（如定时推送 fireAt）不动

## 口径说明与偏离

- MCP 时间字段全部保持 ISO UTC 输出，未改动（`lib/mcp` 仅 test_channel 的消息内容时间走用户时区）
- 监控/心跳的 cron 表达式仍按 UTC 解释（简报时刻清单未包含 cron，属技术表达式，保持原语义）；摘要线如需「按用户时区的每天 HH:mm」，应用 `nextDailyOccurrenceUtc` 而不是改 cron 解释
- 消息模板内置函数 `now()`（`lib/template.ts`）保持原语义（模板自带 timezone 参数），未接入用户时区，属推送内容而非界面显示
- 墙钟时刻在夏令时不存在/歧义时的折叠约定：不存在取切换后、歧义取较早一次，已在单测固化
- 渠道测试消息的时间从写死 SG 改为用户时区，属显示语义收敛；如需保持固定 SG 请在合并时回退该文件的 timeZone 参数传递

DONE
