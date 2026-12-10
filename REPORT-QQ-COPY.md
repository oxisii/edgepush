# QQ 面板文案精简

分支 `fix/qq-panel-copy-trim`，工作树 `/data/workspace/onpush-qq-copy`。开工核对：工作树已在 `origin/main` `5e5a2cd`（PR #37 深色按钮合并后；简报写的 `045e031` 已被 main 前进一步，`045e031` 是其祖先），与 `origin/main` 0/0，无需 rebase；`git config` 作者/邮箱已设为 `chuyiyue` / `92413270+chuyiyue@users.noreply.github.com`；`node_modules` 为 `cp -al` 硬链接（`link count 3`，非符号链接，Turbopack 正常编译）。

只改 `components/channel-form/qq-fields.tsx`，行为、接口、D1、网关逻辑、其他通道面板一个字节未动。`git diff --stat`：1 file changed, 19 insertions(+), 24 deletions(-)。

## 按钮文字

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| 操作行 1 | 刷新状态 | 刷新 |
| 操作行 2 | 建立连接 | 连接 |
| 操作行 3 | 显示加好友二维码 | 二维码 |
| 操作行 4 | 测试 | 测试（不动） |
| 二维码卡片 | 复制加好友链接 / 复制 QQ 号 / 复制名片链接 | 加好友链接 / QQ 号 / 名片链接（`Copy` 图标保留） |
| 默认接收人旁 | 复制 | 复制（不动） |

`copyText(text, label)` 的 label 参数、Toast 文案均未改（例如仍提示「加好友链接已复制」）。

## 页面注释

| 位置 | 处理 |
| --- | --- |
| 标题行副文案「每个通道用自己的 AppID + AppSecret 和独立网关连接」 | 删。标题行回到单行「QQ 官方机器人（q.qq.com 创建）」+ ⓘ |
| IP 白名单长说明 | 本来就在标题 ⓘ 里，保持 ⓘ 内展示，不再 inline（随上一条一起只剩 ⓘ） |
| 未填凭据红色提示「请填写本通道的 AppID 和 AppSecret…」 | 整段删。`credentialsFilled` 仍驱动按钮禁用态与连接状态文案，状态自明 |
| 二维码卡片三段说明 | 只留一行「用手机 QQ 扫码加好友」；「发一句话即登记为默认接收人（约 5 分钟内生效）」与「也可以在手机 QQ 里搜索「昵称」添加；二维码内容只含加好友链接，不含 AppSecret」折进该行旁的 ⓘ（aria-label `加好友说明`） |
| `接收人 openid（可选）` 字段下说明 | 删。占位文字「留空则发给绑定的默认接收人」保留；「不是 QQ 号」折进字段标签旁的 ⓘ（aria-label `接收人 openid`） |
| 「尚未绑定：请扫码加机器人为好友…」 | 只留「尚未绑定」，操作说明折进旁边 ⓘ（aria-label `绑定说明`） |
| 连接状态 / 默认接收人 / 最近错误 | 状态数据，原样保留 |

没有新增注释，没有「原」字样，没有简报之外的改动。字段标签包 `div.flex.items-center.gap-1` 的写法照抄同仓 `weixin-fields.tsx` 既有模式；`InfoHint` 组件本身未改。

## 验收

命令（均在本工作树、最终文件上跑）：

- `npx tsc --noEmit` → exit 0，0 错误。
- `pnpm build`（Next 15.5.27 生产构建）→ exit 0，`/channels` 9.08 kB 正常产出。
- `pnpm test`（vitest，附带跑）→ 4 文件 / 78 用例全过。

真浏览器（`next dev --turbopack` :3202 + Chromium，登录态为本地 D1 注册账号；`/api/qq/status`、`/api/qq/bot-info` 用本地替身报文，不触生产数据）逐项核对：

| 用例组 | 结果 |
| --- | --- |
| 桌面 1440 / 移动 390 面板布局（已绑定 + 二维码卡展开） | 12/12 通过 |
| ⓘ 折叠内容 + 未绑定态 | 8/8 通过 |
| 未绑定态改前对照 | 3/3 通过 |

- 无溢出：两种宽度下 `documentElement.scrollWidth - clientWidth = 0`；弹窗自身横向 `scrollWidth == clientWidth`（543/543、349/349）；弹窗内没有任何元素被裁切（`sr-only` 无障碍文本除外）。
- 无断行问题：4 个操作按钮在两种宽度下都单行、不折行；桌面 4 枚一行，移动 390 也收回一行（改前移动端第二行只剩「测试」一枚）。标题行改前在 1440 断成「…创/建）」，改后单行。
- 折叠内容确实进了 ⓘ：`说明` → 含「IP 白名单」「Worker 出口 IP」；`加好友说明` → 含「5 分钟内生效」「搜索」；`绑定说明` → 含「扫码加机器人为好友」；`接收人 openid` → 含「不是 QQ 号」。
- 删掉的文案确实不在了：标题副文案、红色提示、卡片另两段、openid 字段下说明、尚未绑定的操作说明，5 项在改后 DOM 里全为 false（改前全为 true）。
- 未填凭据（清空 AppID）对照：改前有红色长提示 `true`，改后 `false`，此时「连接 / 二维码 / 测试」仍为禁用态，「刷新」仍可用；连接状态文案为「未填写本通道的 AppID/AppSecret」，说明信息没丢。

量化（同一替身报文、同一浏览器）：

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 面板正文字符数（去空白） | 498 | 311（−37.5%） |
| 面板按钮文字字符数 | 49 | 34 |
| 弹窗内容高度 桌面 1440 | 1293 px | 1160 px |
| 弹窗内容高度 移动 390 | 1413 px | 1220 px（少滚 193 px） |
| 弹窗宽度 桌面 / 移动 | 543 / 366 px | 543 / 366 px（不变，无布局位移） |

## 截图

改动前（`/tmp/qq-copy-shots/before/`）：

- `desktop-dialog.png` 桌面 1440 面板顶部
- `mobile-dialog.png` 移动 390 面板顶部（改前标题断成两列、按钮折两行）
- `mobile-bottom-dialog.png` 移动 390 卡片与 openid 字段
- `desktop-empty-creds-dialog.png` 未填凭据（红色长提示）
- `unbound-desktop.png` 尚未绑定（inline 操作说明）

改动后（`/tmp/qq-copy-shots/after/`）：

- `desktop-dialog.png`、`mobile-dialog.png`、`desktop-bottom-dialog.png`、`mobile-bottom-dialog.png`
- `desktop-empty-creds-dialog.png` 未填凭据（红提示已无，按钮禁用自明）
- `unbound-desktop.png`、`unbound-mobile.png` 尚未绑定（只留状态 + ⓘ）
- `popover-qr-desktop.png`、`popover-qr-mobile.png` 二维码卡片 ⓘ 展开

原始量测数据同目录：`desktop.json`、`mobile.json`、`facts.json`、`empty-creds.json`、`unbound.json`、`popovers.json`、`popover-geometry.json`、`results.json`、`popover-results.json`。scratch 目录，未入库（脚本 `panel.cjs`、`popovers.cjs`、`measure-popover.cjs`、`seed.cjs` 也在同一目录）。

## 边界与说明

- 移动 390 宽度下，`InfoHint` 弹出层右边缘落在视口右沿（popover right = 390，弹窗 right = 378），视觉上被弹窗右内边距裁掉 12 px（只有内边距，文字完整）。这是共用 `components/shell/info-hint.tsx` 的既有行为——改前改后 `说明` 的 popover 几何逐字段相同（`x=102 right=390 w=288 h=178`，overhang 12，`beyondViewport=0`，`docOverflowX=0`），新增的三个 ⓘ 走的也是同一条路径；不是本次引入，`InfoHint` 不在本单范围，未动。
- 本地 dev 配置来自 `/data/workspace/edgepush` 工作树的 gitignore 项：`wrangler.jsonc`、`.dev.vars`、`.wrangler/`（本地 D1 状态），另按需写了 `.env.local`（只含 `AUTH_SECRET`/`AUTH_TRUST_HOST`，dev 起服务时 NextAuth 需要）。本地 D1 里塞了一个测试账号与一条 QQ 通道记录（`/tmp/qq-copy-shots/seed.cjs`），全部只落在本地 `.wrangler/`，生产数据与线上环境未触碰。
- 真机像素确认（Roye 的手机，含深色）留给她本人；这里只有 Chromium 无头渲染结论。

DONE
