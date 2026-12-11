# REPORT-FOLLOWING-LEGACY-TYPE 老关注的类型列识别 RSSHub 路由

## 任务与基线

- 简报：`/tmp/brief-onpush-following-legacy-type.md`。
- 分支 `fix/following-legacy-platform-type`，工作树 `/data/workspace/onpush-following-legacy-type`，基底 `origin/main` = `641df0f`。
- 范围：只改展示层。数据库、拉取逻辑、`type` 字段、迁移一律不动。

## 根因

RSSHub UI 上线前建的两条关注（生产 D1 只读核查过：`/telegram/channel/landiansub`、`/telegram/channel/resetnowai`）是把 RSSHub 订阅地址贴进**纯 RSS** 建出来的，库里就是 `type=rss`、`rsshub_target=null`，平台信息只留在 `source_url` 的路由里。类型列原来 100% 按 `type` 取值，所以显示 RSS。新建的 RSSHub 目标有 `rsshubTarget`，不受影响。

## 改动

1. 新增 `lib/following/type-label.ts`：
   - `detectRsshubRouteTarget(sourceUrl)`：取源地址的路径（完整 URL 只取 pathname，丢掉查询串与锚点；裸路径同样处理），按相邻两段匹配 `/telegram/channel/` → Telegram、`/twitter/user/` → X；路径里出现 `youtube` 段 → YouTube。匹配不上返回 `null`。主机名不参与匹配，因此 `https://www.youtube.com/feeds/videos.xml?...` 这类纯 RSS 仍算 RSS。
   - `followingTypeLabel({ type, rsshubTarget, sourceUrl })`：`rsshub` 按 `rsshubTarget` 显示（缺失退回 RSSHub）→ `github` 显示 GitHub → `rss` 先看源路径是否 RSSHub 路由，认得出来显示平台，认不出来显示 RSS。
2. `app/(console)/following/following-manager.tsx`：删掉组件内的 `typeLabel`，桌面表格单元格与移动端名称下的那一行都改用 `followingTypeLabel`（两处本来就共用同一个函数，所以桌面与移动必然一致）。
3. 新增 `tests/following-type-label.test.ts`（11 项）：两条生产样本、裸路径、X/YouTube 路由、子路径部署、带 query、大小写、新建 RSSHub 目标三平台、`rsshubTarget` 缺失、纯 RSS、主机名含 youtube 的纯 RSS、GitHub、空源。

不动的部分：`source_url` / `type` / `rsshub_target` 存值、`computeFollowingSource`、拉取与去重、`stripPlatformSuffix`、D1 schema（无新迁移）。

## 验证

环境：本地 `next dev`（Turbopack）+ 本地 D1（`wrangler d1 migrations apply --local`，18 个迁移全绿）+ mock 数据（直接 SQL 塞进本地 D1，与生产两条老关注同形），`node_modules` 用 `cp -al` 硬链接克隆自主工作树。

静态与单测：

- `pnpm exec tsc --noEmit`：0 错误（`TSC_EXIT=0`）。
- `pnpm vitest run`：10 个文件 / 146 项全通过（含新增 11 项）。
- `pnpm build`：通过（`✓ Compiled successfully`，`BUILD_EXIT=0`）。

实测（登录本地库里的账号走 Credentials 登录拿到真会话，curl 取 SSR HTML + Playwright 真渲染）：

1. 改动后 `/following` 七行类型列：

   | 条目 | 形态 | 类型列 |
   | --- | --- | --- |
   | vercel/next.js | github | GitHub |
   | 示例博客（sspai.com/feed） | 纯 rss | RSS |
   | MKBHD | 新建 rsshub（youtube） | YouTube |
   | Elon Musk | 新建 rsshub（x） | X |
   | 某个 Telegram 频道 | 新建 rsshub（telegram） | Telegram |
   | ResetNOW（`/telegram/channel/resetnowai`） | 老关注 rss | **Telegram** |
   | 蓝点网订阅频道（`/telegram/channel/landiansub`） | 老关注 rss | **Telegram** |

2. 改前对照：把组件改动 `git stash` 后同一页面重新取一遍，两条老关注确实是 RSS（`ResetNOW … RSS`、`蓝点网订阅频道 … RSS`），`git stash pop` 复原。所以差异来自本次改动，不是 mock 或缓存。
3. 移动端一致：Playwright 390×844 真渲染，每行名称下的 `sm:hidden` 行读到 GitHub / RSS / YouTube / X / Telegram / Telegram / Telegram，与桌面列逐行相同；截图确认「蓝点网订阅频道 Telegram」「ResetNOW Telegram」可见。1280×900 同理。
4. 客户端刷新路径：`/api/followings` 的 JSON 里带 `sourceUrl`，`refresh()` 拿到的列表与 SSR 同源，类型列不依赖服务端额外字段。
5. 库值原样：渲染完再查本地 D1，`f-legacy-*` 仍是 `type=rss`、`rsshub_target=null`、`source_url` 是完整地址，没有任何回写。

## 已知边界

- 设置面板里的「类型」下拉仍按库里的真实值显示「RSS/Atom 订阅」，源地址也显示原始完整地址。这是刻意的：那条关注在库里确实是纯 RSS，面板编辑的是真实存储；把它显示成 Telegram 就得把 `source_url` 改写成路由（还要知道实例地址），既超出展示层，也可能动到拉取行为。要「转正」成 RSSHub 关注得单独做一次改源。
- 只认简报给的三类路由（`/telegram/channel/`、`/twitter/user/`、含 `youtube` 段）。RSSHub 其它平台的订阅地址贴进纯 RSS 建的关注仍显示 RSS，按需再扩。
- 匹配是「路径里出现该段」级别，不是对着 RSSHub 路由表穷举：若某个纯 RSS 的路径恰好形如 `/telegram/channel/...` 会被显示成 Telegram（罕见，且那种地址本来多半就是 RSSHub 路由）。
- RSSHub 实例被换过、老地址路径不是这三类的老关注，仍然是 RSS——没有额外信息可依。

## 提交与推送

分支 `fix/following-legacy-platform-type`，推送到 `origin`。按协调员口径未合 main、未部署。

DONE
