# EdgePush UI — SMSinBox 侧栏

## 结果

管理台从顶栏主导航改回 SMSinBox 式侧栏：左侧固定导航，顶栏只放页面标题和用户菜单。导航是数据配置，后续 Opush 页面加 `href` 即可出现，shell 不用重写。只改了呈现和文案，没有改接口、数据或路由。

## 改了什么

- `components/shell/nav.ts`：分组配置。已上线的项是「推送 / 接口」和「系统 / 渠道」。接口组、推送历史、定时推送、监控、状态页、心跳、GitHub / Vercel / Stripe / Sentry 留在配置里、没有 `href`，侧栏不渲染成链接，也不新增页面。
- `components/shell/app-shell.tsx`：左侧边栏 + 顶栏。桌面宽 248px，可收成图标轨并记住选择；640–1023 为 64px 图标轨；窄于 640px 收成抽屉，汉堡按钮打开，点遮罩、按 Esc 或点导航关闭。当前项 `aria-current="page"` 高亮。
- 页面标题从内容区抬到顶栏。渠道、接口页上的说明段删掉。空状态、删除确认、测试提示去掉句末句号。
- 个人微信、Telegram 的长说明收进 ⓘ，悬停或点击展开。Bark、Webhook 里和输入框重复的说明删掉。模板表单去掉「请填写以下字段」。
- 登录（以及共用的注册壳）改成居中卡片，登录页不再重复「使用用户名密码或 GitHub 登录」。
- 配色收到中性灰：主按钮近黑，侧栏与画布同色，当前项浅灰底。控件都还在，搜索、新建、页签、用户菜单没有删。

## 实测

1. `pnpm install` 后 `pnpm build` 通过（Next.js 15.5.27，含类型检查）。`pnpm lint` 无新增 error。原有警告仍在 `lib/db/schema/endpoint-groups.ts`（未改该文件）。本机 pnpm 12 不读 `package.json` 的 `pnpm.onlyBuiltDependencies`，安装时加了 `--config.dangerouslyAllowAllBuilds=true`，没有把这个配置写进仓库。
2. 本地 dev（`next dev`，本地 D1，临时账号）：
   - `GET /login`（未登录）200
   - `GET /admin`（已登录）307 到 `/admin/endpoints`，跟随跳转 200。这是原来的首页跳转，没有改。
   - `GET /admin/channels` 200
   - `GET /admin/endpoints` 200
   - `GET /admin/endpoint-groups` 404。仓库里没有这个路由，简报禁止新页面。接口组仍是 `/admin/endpoints` 上的「接口组」页签；导航配置里留了 `endpoint-groups` 槽位，没有链接。
   - 浏览器：桌面侧栏 248px，分组「推送」「系统」，「接口」为当前项，标题在顶栏，没有横向溢出。390px 抽屉默认在屏外，汉堡按钮打开后宽 320px、分组和文字都在，遮罩存在，溢出 0。800px 图标轨 64px，溢出 0。
   - 页签「接口组」可切换，搜索框和空状态都在。登录页桌面和 390px 都没有溢出，用户名、密码、继续、GitHub、注册都在。
3. 管理台和登录页可见文案没有以「。」结尾的句子。404 文案同样去掉了句末句号。`lib/channels` 里的模板字段说明没有改。

未合并 main，未部署。

DONE
