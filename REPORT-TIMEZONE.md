# REPORT-TIMEZONE

分支 `feat/timezone-setting`（已 rebase 到 origin/main 56c45ff，摘要线与指令线合并接线完成）。本线交付系统设置可改的 IANA 时区基础设施，并把摘要/静默/每周报告/指令线的时刻逻辑全部接到共用时区工具上。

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

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`pnpm vitest run` 28 文件 360 例全过（含时区层 24 例与接线用例）
- 本地 D1（wrangler --local，未触碰生产）实测：
  - 服务端渲染：fireAt `2026-12-13T02:00:00Z` 在 SG 显示 `2026-12-13 10:00`，切 `America/New_York` 后显示 `2026-12-12 21:00`，mcp-keys 与公共 /status 页同步变化，切回 SG 显示复原一致
  - 数据不变：切换前后 `/api/schedules` 返回的 `fireAt` 恒为 `2026-12-13T02:00:00.000Z`
  - 真实浏览器（headless Chromium，登录态）UI 全流程：设置页下拉 418 个时区带 GMT 偏移，选 NY 保存后触发器显示 `America/New_York (GMT-05:00)`，列表显示随之变化；改回 `Asia/Singapore (GMT+08:00)` 复原；控制台零错误零警告（无水合不一致）
  - 端到端触发换算：浏览器在定时推送表单输入 `2026-12-14 09:00`（SG），落库 `2026-12-14T01:00:00.000Z`
  - 视口：设置页 1280 与 390px（scrollWidth=clientWidth=390，无横向溢出）均正常
  - 非法时区 POST 返回 400

## 合并接线（rebase origin/main 56c45ff 后，已完成）

### 冲突解决

`app/(console)/settings/page.tsx`、`settings-manager.tsx`、`app/api/settings/route.ts` 三处冲突两边功能全保留：摘要时间、每周报告（开关/星期/时间/目标通道）、AI 指令开关、任务频率与「时区」面板/字段共存，GET/POST 两边字段都在，POST 空更新校验合并双方条件。

### 时刻接线（全部走 lib/timezone.ts，运行入口先 `getTimezone(db)`）

- `lib/channels/events.ts`：删除 `SGT_OFFSET_MINUTES`/`sgtMinutesOfDay`/`sgtDayOfWeek`/`sgtDateKey`，新增 `zoneMinutesOfDay`/`zoneDayOfWeek`/`zoneDateKey`（基于 `zoneParts`）；`isInSilentPeriod`/`resolveChannelSendDecision`/`isDailyTimeDue`/`isWeeklyTimeDue` 首参改为 timeZone。静默窗口改用 `minutesOfDayInZone` + `isInDailyWindow`（跨午夜回绕、start==end 零长度、起点含终点不含，语义与原实现一致）
- `lib/push.ts` `sendToChannels`：`getTimezone(db)` 后传入发送决策，静默暂存按用户时区判定
- `lib/hold-queue.ts` `flushChannelHolds`：同上，补发窗口判定按用户时区
- `lib/digest.ts`：`runDigestDelivery` 按库中时区做 `isDailyTimeDue`，`markDigestDelivered` 落库 `zoneDateKey(tz, now)`（交付标记为用户时区日）
- `lib/weekly-report.ts`：标题日期区间改 `zoneParts` + `addLocalDaysUtc(tz, now, -7)`；`runWeeklyReportTask` 的星期/到点判定与 last_date 均按用户时区
- `lib/commands/execute.ts`：状态/监控/确认/静默回复里的时刻展示改 `zoneParts`（用户时区墙钟）；「静默 X」与确认的存储仍是 UTC 瞬时（时长语义，无时区换算需求），不受影响
- 用户可见文案：设置页摘要/每周提示、通道表单静默提示、MCP 静默字段描述从「新加坡时间」改为「按设置时区」

### 默认行为一致性

默认时区 Asia/Singapore 时：`minutesOfDayInZone`/`zoneDateKey`/`zoneDayOfWeek` 与原 `sgtMinutesOfDay`/`sgtDateKey`/`sgtDayOfWeek` 逐位一致（+8 无夏令时），静默窗口、摘要到点、每周到点、报告区间标签的判定结果与现状相同。已知边界：交付标记（digest/weekly last_date）存的是当时时区的日字符串，切时区当天若新旧时区当日日期相同则该本地日不重复触发，与原 dateKey 语义一致的既有设计，不迁移不重写。

### 接线单测

- `tests/channel-events.test.ts`：全部改新签名，保留默认 SG 行为断言；新增切换 NY 后同一 UTC 时刻的本地日期/星期变化、09:00 触发点换算为 14:00Z、跨午夜静默窗口按 NY 墙钟判定、同一时刻两时区判定不同
- `tests/weekly-report.test.ts`：`buildWeeklyReportMessage` 加 timeZone 参数，新增标题区间换算用例（SG `12/05 ~ 12/12`、NY 同一时刻 `12/04 ~ 12/11`）
- `tests/push-filter.test.ts`：stub db 支持 app_settings，新增「设置时区后静默窗口按新时区墙钟判定」全链路用例（`getZoneOffsetMs` 现算偏移，夏令时季节不 flake）；原默认 SG 用例不变
- 全量：`pnpm vitest run` 28 文件 360 例全过

### 本地 D1 实测（wrangler --local，未触碰生产、未发真实推送）

`wrangler d1 migrations apply onpush --local` 建本地库后，用一次性 vitest 脚本（node:sqlite 实现 D1 shim，跑完即删）直连本地 D1 实测：默认回落 Asia/Singapore 且摘要到点/静默/每周判定与原 SG 行为一致；`setTimezone` 落库 `app_settings.app_timezone`；切 America/New_York 后摘要 09:00 触发点换算为 14:00:00Z（13:59Z 不触发）、静默 22:00–08:00 按 NY 墙钟回绕判定、`runDigestDelivery` 实际读库判定并按新时区写 `digest_last_date`、每周报告未启用路径正常。测试键已从本地库清理。

## 口径说明与偏离

- MCP 时间字段全部保持 ISO UTC 输出，未改动（`lib/mcp` 仅 test_channel 的消息内容时间走用户时区）
- 监控/心跳的 cron 表达式仍按 UTC 解释（简报时刻清单未包含 cron，属技术表达式，保持原语义）；摘要线如需「按用户时区的每天 HH:mm」，应用 `nextDailyOccurrenceUtc` 而不是改 cron 解释
- 消息模板内置函数 `now()`（`lib/template.ts`）保持原语义（模板自带 timezone 参数），未接入用户时区，属推送内容而非界面显示
- 墙钟时刻在夏令时不存在/歧义时的折叠约定：不存在取切换后、歧义取较早一次，已在单测固化
- 渠道测试消息的时间从写死 SG 改为用户时区，属显示语义收敛；如需保持固定 SG 请在合并时回退该文件的 timeZone 参数传递

DONE
