# REPORT-FOLLOWING-SUFFIX 追踪条目名字去平台后缀

## 任务与基线

- 简报：`/tmp/brief-onpush-following-edit.md`（sha256 `eb8ebed3…595f`，已核对），其中「追加」一节第 4 条即本任务，只做这一条。
- 其余六条已在 main（`86c261b`），本线未触碰。
- 分支 `feat/following-name-suffix`，工作树 `/data/workspace/onpush-following-suffix`，基底 `origin/main` = `86c261b`。

## 根因

新建时没填名字会拿订阅源标题当名字（`app/api/followings/route.ts` 的 `feedTitle` 兜底）。RSSHub 的订阅标题自带平台名，于是库里存下「蓝点网订阅频道 - Telegram Channel」这类名字，列表、设置面板、推送文案都把它原样带出来。平台类型本来就由「类型」列显示，名字里再带一遍是冗余。

## 去后缀覆盖的标题形态（以 RSSHub 实际实现为准）

对着 RSSHub 源码 `DIYgod/RSSHub@master` 核过，不是猜的：

| 目标 | 路由 | 实际标题形态 |
| --- | --- | --- |
| Telegram | `/telegram/channel/:username` | `{频道名} - Telegram Channel`（搜索标题前置 `"{关键词}" - `） |
| X | `/twitter/user/:id` | `Twitter @{名字}`，平台名在前 |
| YouTube | `/youtube/user|channel/...` | `{频道名} - YouTube`（直播 `{频道名} - Live - YouTube`） |

依据：`lib/routes/telegram/channel.ts` 的 `feedTitle = channelName + ' - Telegram Channel'`；`lib/routes/twitter/user.ts` 的 `title: \`Twitter @${userInfo?.name}\``；`lib/routes/youtube/api/{google,youtubei}.ts` 的 `\`${channelName} - YouTube\``。

因此处理函数除了去尾部 ` - 平台名`（Telegram / Telegram Channel / YouTube / YouTube Channel / Twitter / X，兼容长短中划线、大小写），还去掉 X 的前缀形态 `Twitter @名字`。

## 改动

1. 新增 `lib/following/name.ts`：`stripPlatformSuffix(raw)` —— 去掉末尾平台标记（顺带 trim），没有标记的名字原样返回，去完为空也不返回空名。显示、派生、推送共用这一个函数。
2. `app/api/followings/route.ts`：`feedTitle` 兜底改为 `stripPlatformSuffix(initial.feedTitle)`，派生默认名字直接就干净；兜底顺序（标题 → 主机名 → sourceLabel）与 GitHub 分支不动。
3. `app/(console)/following/following-manager.tsx`：列表名称列、设置面板名称输入框、删除确认文案都走 `stripPlatformSuffix`。桌面端与移动端是同一个名称单元格，一处改动两端一致。
4. `lib/following/run.ts`：`buildPushPayload` 里 `followingName` 统一取去后缀的名字，正文「X 有新内容：…」与 `followingName` 字段都不再带平台标记；GitHub 分支的文案（用 owner/repo）不变。
5. 新增 `tests/following-name-suffix.test.ts`：三目标标题形态、大小写/破折号、无后缀名字不受影响、空输入保护，以及 `checkFollowing` 实际推送文案的断言（真起 webhook 回声服务，断言收到的正文带「蓝点网订阅频道 有新内容」且不含「Telegram Channel」）。

不动的部分：数据库里的存值（无迁移、无回写）、RSSHub 标题本身、推送去重与重试逻辑。

### 一处刻意的取舍

设置面板里的名字输入框显示的是去后缀的名字，但**只有用户真的改过名字才提交 `name`**（`nameSeed` 记住面板打开时的展示值，未变则不发送）。这样「打开面板顺手改个开关再保存」不会把库里的原值静默改写，`不动数据库存值` 在保存路径上也成立。

## 验证

环境：本地 `next dev`（Turbopack）+ 本地 D1（`wrangler d1 migrations apply --local`）+ 可控 mock（RSSHub 形态订阅源在 1200、webhook 回声在 18080）。工作树 `node_modules` 用 `cp -al` 硬链接克隆自主工作树。

静态与单测：

- `tsc --noEmit`：0 错误。
- `vitest run`：9 个文件 / 135 项全通过（含新增 7 项）。
- `pnpm build`：通过（`EXIT=0`）。

实测（带会话 cookie 的 curl + Playwright 读面板）：

1. 新建不填名字，三个目标派生出的名字都已去后缀：
   - Telegram：订阅标题 `蓝点网订阅频道 - Telegram Channel` → 库里 `蓝点网订阅频道`
   - X：`Twitter @Elon Musk` → `Elon Musk`
   - YouTube：`MKBHD - YouTube` → `MKBHD`
   - 无后缀的源（真实 `https://blog.cloudflare.com/rss/`）→ `Cloudflare Blog`，原样。
2. 存量带后缀条目（直接 SQL 把名字改成 `蓝点网订阅频道 - Telegram Channel`，模拟改造前建的条目）：
   - 列表页 SSR 出来的名称是 `蓝点网订阅频道`；页面上「Telegram Channel」只出现在 RSC 载荷里的原始存值，不出现为可见文字。
   - 设置面板名称输入框读到的值是 `蓝点网订阅频道`。
   - 移动宽度（390px）下名称同样无后缀。
   - 无后缀条目 `示例博客` 在列表与面板里都原样。
3. 推送文案：mock 源加一条新条目后手动检查该条目，webhook 收到
   `【更新】第二条消息 / 蓝点网订阅频道 有新内容：第二条消息 …`，没有「Telegram Channel」。
4. 库值原样：推送跑完后再查 D1，该行名字仍是 `蓝点网订阅频道 - Telegram Channel`；`checkFollowing` 的更新语句里不含 `name` 字段（单测也断言了这一点）。面板不改名字直接保存后，库值仍带后缀；把名字改成「蓝点网」保存后，库里变成 `蓝点网`（改名照常生效）。

## 已知边界

- 分隔符按 RSSHub 的形态只认中划线（`-`、`–`、`—`），不认 `|`、`·` 等；尾部标记最多去 3 层，防异常输入。语义上可能被误去的只有恰好以「 - X」结尾的自定义名字，取舍见 `lib/following/name.ts` 注释。
- YouTube 直播标题去完是 `{频道名} - Live`（`- Live` 不是平台名，保留）。
- 只有展示层去后缀，D1 里的历史值不迁移（简报要求）。用户若在面板里主动改名，才会写回新名字。
- `item.title`、最新条目、日志等其它文本不涉及本任务，未改。

## 提交与推送

分支 `feat/following-name-suffix`，已推送到 `origin`。

DONE
