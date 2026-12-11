# REPORT-FOLLOWING-TYPE-LABEL：追踪列表类型列按表单类型精简显示

分支 `fix/following-type-label-simplify`，基底最新 origin/main（6507def）。未合 main、未部署，合并部署由协调员做。

## 改动

`lib/following/type-label.ts` 改为只看存储的 `type` 与 `rsshubTarget`，删掉按源地址路由识别平台（PR #45 的 `detectRsshubRouteTarget`），三类来源的分类归属直接读 `lib/following/rsshub-sources.ts` 元数据（`rsshubCategoryOf` + `RSSHUB_SOURCE_CATEGORIES`）。

| 存储 | 类型列显示 |
| --- | --- |
| `type=github` | GitHub |
| `type=rss` | RSS（含源地址是 `/telegram/channel/...` 的两条老关注） |
| `type=rsshub`、`rsshub_target=telegram` | Telegram |
| `type=rsshub`、`rsshub_target=youtube` | YouTube |
| `type=rsshub`、来源属应用更新（appstore/apkpure/firefox/ipsw/miui/androidsdk） | 应用更新 |
| `type=rsshub`、来源属天气预警（hko/jma/tqyb/typhoon121/outagereport） | 天气预警 |
| `type=rsshub`、来源属新闻（bbc/reuters/engadget/9to5/nhk） | 新闻 |
| `type=rsshub` 但目标缺失 | RSSHub |

- `tests/following-type-label.test.ts` 按新映射重写：两条老 RSS 必须显示 RSS，Telegram / YouTube 显示精简名，三类各一条显示分类名，遍历 `RSSHUB_TARGETS` 与 `RSSHUB_SOURCES` 校验每个来源都归到元数据里的分类名。
- 桌面表格与移动端次要行本来就共用 `followingTypeLabel(f)`，取值同源，无第二处映射。
- 设置面板未改：仍按真实 `type` / `rsshubTarget` / `sourceLabel` 回显（如「新闻 → BBC → World Asia」）。`lib/following/name.ts` 未改。数据库与 D1 迁移未动，未向生产 D1 写任何数据。

## 验收结果

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过。
- `vitest run`：11 文件 164 测试全部通过（type-label 8 个用例按新映射重写）。
- 本地 dev（`next dev --turbopack`）+ 本地 D1 mock（wrangler `--local`，migrations 0018 全量应用），造 8 条关注实测：

| 关注 | 存储 | 桌面类型列 | 移动端次要行 |
| --- | --- | --- | --- |
| 蓝点网订阅频道 | `rss`，源 `/telegram/channel/landiansub` | RSS | RSS |
| Resetnow.ai 重置动态 | `rss`，源 `/telegram/channel/resetnowai` | RSS | RSS |
| durov 频道 | `rsshub` + `telegram` | Telegram | Telegram |
| LinusTechTips 频道 | `rsshub` + `youtube` | YouTube | YouTube |
| next.js 新版本 | `github` | GitHub | GitHub |
| WhatsApp 新版本 | `rsshub` + `appstore` | 应用更新 | 应用更新 |
| 香港天文台地震 | `rsshub` + `hko` | 天气预警 | 天气预警 |
| BBC World Asia | `rsshub` + `bbc` | 新闻 | 新闻 |

- headless Chromium 实渲染复验：390px 移动视口下桌面类型列 `display:none`、移动端次要行可见，8 行取值与桌面完全一致；打开设置面板，蓝点网那条显示「RSS/Atom 订阅」与源地址，BBC 那条显示「新闻 / BBC / 栏目 World Asia」，香港天文台那条显示「天气预警 / 香港天文台」。
- 渲染与交互后回查本地 D1：8 行 `followings` 前后 sha256 均为 `784ef89f…`（未变），`following_items`、`following_channels` 均为 0，无回写。
- 工作树 node_modules 为 `cp -al` 硬链接克隆；`wrangler.jsonc`、`.dev.vars`、`.env.local` 为本地开发配置，gitignore 未提交。

DONE
