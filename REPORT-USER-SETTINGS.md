# REPORT-USER-SETTINGS

分支 `feat/user-settings`（基底 origin/main c3ef271）。参考 SMSinBox 最新 origin/main 的用户设置实现，按 OnPush 单账号形态取舍，交付个人设置页、GitHub 绑定管理、密码、活跃会话管理与用户菜单入口。

## 实现

### 个人设置页 `/profile`（新）

- `app/(console)/profile/page.tsx` + `profile-manager.tsx`：服务端加载资料/绑定/会话，客户端管理
- 分组规格与设置布局线一致：`components/shell/settings-section.tsx` 提供 `SettingsSection`/`SettingsRow`，内容抄自设置布局线（未合并线上的 `settings-layout.tsx`），容器 `mx-auto max-w-3xl`；该线合并后两处可合一
- 四节：个人资料（头像/显示名/用户名/邮箱）、登录方式（密码登录与 GitHub 状态）、密码、活跃会话
- 入口：用户菜单新增「个人设置」，位于「系统设置」之上，两处变体共用；middleware 增加 `/profile` 保护

### 个人资料

- 显示名：去首尾空白，1–30 字；用户名：沿用注册规则（字母/数字/下划线/横杠、≤20、非邮箱格式），改前查重，被其他账号占用则拒绝
- 控制台布局改从 D1 读用户行渲染头像与名字，改显示名/头像后 `router.refresh()` 全站即时生效，不依赖 JWT 内的旧值
- 邮箱只读展示，绑定 GitHub 时自动同步（取舍见下）

### 头像（采纳 SMSinBox 的自定义上传）

- GitHub 头像为默认源（绑定时同步）；另支持上传自定义头像：PNG/JPEG/WebP、≤400KB、data URL 存 `user.image`、服务端魔数校验（`lib/avatar.ts` 新增 `parseAvatarDataUrl`）
- 自定义头像（data URL 的 png/jpeg/webp）不会被 GitHub 同步覆盖；「恢复默认」回到字母头像，重新绑定 GitHub 恢复 GitHub 头像
- 取舍：沿用 SMSinBox 的 data URL 方案而非文件存储——D1 里一行文本即可，无需 R2/独立存储

### GitHub 绑定（单账号准入）

- 状态展示：绑定记录（`account` 表 provider=github 行）+ 登录名（`app_settings.github_login`）
- 绑定/重新绑定：`GET /api/profile/github/bind` 生成 state 写 HttpOnly Cookie 后跳 GitHub 授权；回调复用登录回调地址 `/api/auth/callback/github`，由 `app/api/auth/[...nextauth]/route.ts` 拦截（带绑定 state Cookie 才进入），不动 GitHub 应用配置；完成后写绑定并跳 `/profile?github=bound`
- 解绑防锁死：`canUnbindGithub` 要求用户名与密码同时可用，否则 400「解绑后将没有可用的登录方式，请先设置用户名和密码」；UI 二次确认
- 登录准入策略（`resolveGithubSigninDecision`）：无任何用户时允许 GitHub 引导创建属主；有用户时仅允许已绑定账号登录，未绑定账号一律拒绝——堵上 Auth.js JIT 给任意 GitHub 账号开第二个用户的口子；登录页 GitHub 按钮按「无用户或已绑定」显隐，被拒时 `/login?error=AccessDenied` 显示中文提示（`pages.error` 指到 `/login`）
- 重新绑定直接替换旧绑定；绑定动作发生在已登录会话内 + state Cookie CSRF 防护，未加 SMSinBox 的二次密码确认（会话即凭证，报告说明此取舍）

### 密码（认证层支持，做了）

- `POST /api/profile/password`：已有密码需当前密码校验（SHA-256+盐，沿用现有 `hashPassword`）；GitHub 引导创建的用户首次设置无需当前密码；新密码 ≥8 且不与当前相同；改密成功撤销其他会话
- GitHub 引导用户可先在个人资料补用户名、再设密码，之后即可解绑 GitHub

### 活跃会话（JWT 认证层，加会话记录层实现）

- 认证层为 JWT 策略，本身无服务端会话表；新增 `user_session` 表（drizzle 迁移 0022）作为会话记录层：登录时 JWT 生成随机 `sid`（jwt 回调），`sid` 哈希后作主键，首次访问经守卫时落记录（UA/IP/创建/过期/最近活跃，活跃时间 5 分钟节流更新，过期随 JWT 顺延）
- 守卫 `lib/auth-guard.ts`：控制台布局与全部 API（`api-auth.requireUser`/`requireChannelUser` 改走守卫）校验会话记录，被撤销即视为未登录；middleware 仍只做 JWT 粗粒度门禁，不动
- 撤销：单会话撤销（撤销当前会话前端自动登出）、撤销其他会话；改密自动撤销其他会话
- 取舍：旧 Cookie（无 `sid` 的存量会话）视为有效但不入册、不可撤销，随 30 天 JWT 过期自然消失；会话记录不清理过期/已撤销行（单账号量级可忽略，后续可挂清理任务）

## 单测（3 个新文件，52 例）

- `tests/user-profile.test.ts`：显示名校验、资料修改写库/格式拒绝/占用拒绝/无变化不写库、头像魔数与大小校验、改密（缺当前/错当前/同密码/过短/首次设置/成功撤销其他会话）、解绑与密码登录可用性判断
- `tests/user-sessions.test.ts`：会话 ID 摘要稳定性、记录创建/撤销失效/过期失效/活跃节流/过期顺延/UA 截断、活跃列表过滤、单会话撤销（含重复与越权失败）、撤销其他保留当前
- `tests/github-bind.test.ts`：GitHub 准入策略（引导/匹配/拒绝）、绑定替换与登录名/头像/邮箱同步规则、解绑清理、授权地址与 Cookie 参数、回调拦截判定、UA 解析

## 验证

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`vitest run` 31 文件 412 例全过（含新增 52 例）
- 本地 D1（`wrangler --local`，全新本地库，未触碰生产 D1 与生产账号绑定）实测：
  - 注册/凭据登录正常，首访自动建会话记录（UA/IP/过期时间入库）
  - 改显示名：接口成功、非法用户名 400、浏览器内改「浏览器改的名」后侧栏即时更新并提示「已保存」
  - 头像：PNG data URL 上传成功、SVG 被拒「仅支持 PNG、JPEG 或 WebP 图片」、恢复默认回字母头像
  - 密码：当前密码错误 400、改密成功且其他会话被撤销；GitHub 引导形态（密码置空）免当前密码设置成功
  - 绑定状态：插入绑定行后页面显示「已绑定 @chuyiyue」；解绑在有密码时成功
  - 解绑拦截：密码置空后解绑返回 400「解绑后将没有可用的登录方式，请先设置用户名和密码」，补密码后解绑成功
  - 会话撤销：双会话列表各带「当前」标记，撤销另一会话后该 Cookie 访问页面 307 跳登录、API 401
  - 绑定入口在 GitHub 未配置时跳回个人设置并提示失败（本地无 localhost 回调的 GitHub 应用，真实 OAuth 往返未本地跑，逻辑由单测覆盖）
  - 登录页 GitHub 按钮在「有用户且未绑定」时隐藏；用户菜单点「个人设置」落到 `/profile`
- 真浏览器（headless Chromium + CDP）截图存 /tmp/shots/：profile-desktop-light/dark（1280）、profile-mobile-390-light/dark（390）、user-menu-open、login-desktop-light/dark
- 390px 视口 `scrollWidth === clientWidth === 390`，无横向溢出；深浅色由 `onpush-mode` 切换均正常渲染
- 控制台仅一条 `data-sidebar` 水合属性告警，为基线已有的 localStorage 引导脚本行为（所有控制台页一致），与本次改动无关

## 追加：系统设置任务频率分组（2026-12-12）

- 范围：系统设置页「任务频率」区内按标题分组展示——微信轮询、CMCC 短连、QQ 短连归「通道保活」，其余七项（追踪检查、监控检查、心跳到期扫描、定时推送巡检、推送历史清理、每日摘要与暂存投递、每周报告投递）归「系统任务」。
- 实现：只改 `settings-manager.tsx` 渲染层——`SCHEDULED_TASKS` 仍单列驱动行渲染，分组标题为节内 `h3`，样式与分节标题规格一致（`text-sm font-semibold text-foreground`）；任务语义、默认值与保存逻辑未动。
- 验证：`tsc --noEmit` 0 错误；`pnpm build` 通过；`vitest run` 32 文件 414 例全过。
- 真浏览器（headless Chromium + CDP）：登录后确认「任务频率」节内恰有两个分组标题且归属正确（系统任务 7 项、通道保活 3 项）；桌面 1280 与 390px 视口深浅色（`onpush-mode` light/dark，断言 `data-mode` 与背景色）截图存 /tmp/shots-uicheck/；390px 深浅色 `scrollWidth === clientWidth === 390`，无横向溢出。
- 本地运行取舍：浏览器验证走 `pnpm dev`（middleware 在 Node 环境可读 .env 会正常放行）；`opennextjs-cloudflare preview` 下 middleware 在 workerd 内缺 AUTH_SECRET 会把已登录请求弹回登录页（曾加本地 `.dev.vars` 注入验证，该文件在 .gitignore 内未提交），故预览路径未用于验收。

## 备注

- 未做开放注册、未做多用户管理；`/register` 行为未改（是否在已有用户后关闭注册属独立议题）
- 设置布局线合并后，`components/shell/settings-section.tsx` 与其 `settings-layout.tsx` 内容相同，可合并为一处
- 本地 dev 密钥（`.env`、`wrangler.jsonc`、`.wrangler`）均在 .gitignore 内，未提交

DONE
