# REPORT-FOLLOWING-THREE-CATEGORIES：追踪新增 RSSHub 三类来源报告

分支 `feat/following-three-categories`，基底最新 origin/main（1d04e35，X 下掉线已合入）。提交 81e5249，已 push 到远端分支。未合 main、未部署，合并部署由协调员做。

## 路由核实（铁律：以 DIYgod/RSSHub 原仓库 lib/routes 与官方文档为准，逐条核查 + 真实实例实测）

16 个来源全部核实，无砍掉项；另有 2 处按实际核证据修正：

| 来源 | 路由 | 核证依据 |
| --- | --- | --- |
| App Store | `/apple/apps/update/:country/:id/:platform?` | 仓库 `lib/routes/apple/apps.ts` |
| APKPure | `/apkpure/versions/:pkg/:region?`（region 默认 en） | 仓库 `lib/routes/apkpure/versions.ts` |
| Firefox | `/firefox/release/:platform?`，平台 desktop/android/beta/nightly，默认 desktop | 仓库 `lib/routes/firefox/release.ts` |
| IPSW.me | `/ipsw/index/:ptype/:pname`，ptype = ipsws/otas | 仓库 `lib/routes/ipsw/index.ts` |
| MIUI | `/miui/firmware/:device/:type?/:region?`，type = release/dev，region = cn/global | 仓库 `lib/routes/miui/firmware/index.ts`（简报写的 `/miui/:device/...` 是旧版文档路径，当前仓库与实例均已 404，以仓库为准） |
| Android SDK Platform Tools | `/android/platform-tools-releases`（无参数） | 仓库 `lib/routes/android/platform-tools-releases.ts` |
| 香港天文台 | `/hko/earthquake`（全球地震记录） | 仓库 `lib/routes/hko/earthquake.ts` |
| 日本气象厅 | `/jma/wxchart/:type?`，type = daily/monthly，默认 daily | 仓库 `lib/routes/jma/wxchart.ts` |
| 广东天气 | `/tqyb/sncsyjxh`（广东省内城市预警信号） | 仓库 `lib/routes/tqyb/`，namespace 名「广东天气」 |
| 深圳台风网 | `/121/weatherLive` | 仓库 `lib/routes/121/`，namespace 名「深圳台风网」 |
| Outage.Report | `/outagereport/:name/:count?` | 仓库 `lib/routes/outagereport/index.ts` |
| BBC | `/bbc/:site?/:channel?`，site 如 world-asia（`-` 拼 `/`），留空为头条 | 仓库 `lib/routes/bbc/index.ts` |
| 路透 | `/reuters/:category/:topic?`，分类 world/business/markets/technology/legal/breakingviews/graphics | 仓库 `lib/routes/reuters/common.tsx` |
| Engadget | `/engadget` | 仓库当前 master 只有该路由；官方文档仍写 `/engadget/:lang`，但真实实例实测 `/engadget/chinese` 返回 404、`/engadget` 返回 200，故去掉语言下拉，保留 Engadget 一个来源 |
| 9To5 | `/9to5/:subsite/:tag?`，子站 mac/google/toys | 仓库 `lib/routes/9to5/subsite.ts` |
| NHK | `/nhk/news/:lang?`，语言默认 en，常用 en/zh/zt | 仓库 `lib/routes/nhk/news.tsx` |

## 改动内容

- `lib/db/schema/followings.ts`：`RSSHUB_TARGETS` 扩展为 18 个（原 telegram/youtube + 16 个新来源），text 列无 D1 迁移。
- `lib/following/rsshub-sources.ts`（新）：来源目录元数据——三级分类（应用更新/天气预警/新闻）、每个来源 0-2 个字段定义（下拉只给常用项、输入带占位示例）、字段值与单个 source 字符串的拼接/拆分。
- `lib/following/rsshub.ts`：各来源的路由拼接与输入校验（App Store 支持粘贴应用链接自动解析国家 + ID，也支持手动填国家 + ID），`rsshubRoute` 统一分发；密钥仍只用于出站请求。
- `lib/following/type-label.ts`：类型列/设置面板按 `rsshubTarget` 显示来源名（App Store、APKPure、Firefox、IPSW.me、MIUI、Android SDK Platform Tools、香港天文台、日本气象厅、广东天气、深圳台风网、Outage.Report、BBC、路透、Engadget、9To5、NHK）。
- `lib/following/name.ts`：去平台后缀扩展到 `… | Reuters` 与 `… - Apple App Store`。
- `app/(console)/following/following-manager.tsx`：新建/设置弹窗改为三级选择（类型选分类 → 来源下拉 → 1-2 个字段）；未配 RSSHub 实例时分类与来源均禁用，提示文案同步更新（并顺手去掉了残留的 X 字样）。
- `app/api/followings/route.ts`、`app/api/followings/[id]/route.ts`：`source` 允许空串（无字段来源如香港天文台直接用固定路由），其余校验、创建先拉记现状、改源重置、去重、失败暂停、推送通道多选全部复用现有逻辑。

## 验收结果

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过（两次，含最终改动）。
- `vitest run`：11 文件 168 测试全部通过（新增三类来源路由、类型标签、去后缀用例）。
- 真实 RSSHub 实例拉取：本机无 `RSSHUB_ACCESS_KEY`，生产实例 rss.outtw.com 未带密钥一律 403（与既往报告一致），改用 docker `diygod/rsshub:latest` 本地真实实例逐路由实测：16 条路由中 14 条返回 200 且有真实条目（如 App Store 返回 WhatsApp、APKPure 返回 WeChat 32 条、IPSW.me 返回 122 条、BBC world-asia、路透 world、Engadget 20 条、9To5Mac 10 条、NHK 等）；`/miui/firmware/aries` 与 `/121/weatherLive` 路由存在但上游站点返回 503（非 404，路径正确，系上游不可用）。生产 D1 未写入任何关注。
- 真浏览器实测（headless Chromium 经 CDP 驱动本地 dev）：登录 → /following → 新建弹窗依次选「天气预警 → 香港天文台」「新闻 → BBC → World Asia」「应用更新 → App Store → 填 ID/国家」「新闻 → NHK」「应用更新 → Firefox」，5 条均创建成功（创建时从本地真实 RSSHub 拉到真实标题落本地 D1）；类型下拉选项为 GitHub 新版本 / RSS/Atom 订阅 / Telegram 频道 / YouTube 频道 / 应用更新 / 天气预警 / 新闻，无 X 目标（以最新 main 复验通过）；列表类型列分别显示 香港天文台 / BBC / App Store / NHK / Firefox；打开 BBC 行的设置面板正确回显 新闻 / BBC / World Asia 并展示最新真实条目。
- node_modules 用 `cp -al` 硬链接克隆自主 checkout（gitignore，不影响提交）。

## 备注

- Engadget 语言参数与 MIUI 旧路径均按「核实以原仓库/实例为准」处理，详见上表。
- 本地 .dev.vars / wrangler.jsonc 为 gitignore 的本地开发配置，未提交。

DONE
