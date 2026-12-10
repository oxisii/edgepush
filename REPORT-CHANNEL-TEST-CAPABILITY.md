# 通知渠道测试按通道能力发 — 报告

分支 `feat/channel-test-capability`，基底 `origin/main` `2448538`。改动两处：`lib/channels/test-payload.ts`（实现）与 `tests/channel-test-payload.test.ts`（新增单测）。接口测试（`lib/services/endpoints.ts` 的 `testEndpoint`）未动。

## 各通道发出的测试消息

每条测试只发一条消息，取该通道 `config.templates` 里声明的最丰富格式。

| 通道 | 发出的格式 | 依据（templates 声明） |
| --- | --- | --- |
| 钉钉 | markdown：`markdown.title` + `markdown.text`（`###` 标题、`**加粗**`、`[链接]`） | 声明 text / markdown / actionCard |
| 企业微信 | markdown：`markdown.content` | 声明 text / markdown |
| 企业微信应用 | markdown：`markdown.content` + `touser: @all` | 声明 text / markdown |
| Telegram | HTML：`parse_mode: "HTML"`，正文 `<b>` 与 `<a href>`，通道名做 HTML 转义 | 声明 HTML / MarkdownV2 |
| 飞书 | post 富文本：`content.post.zh_cn.title` + 段落数组（`text` 节点带 `style: ["bold"]`，`a` 节点带 `href`） | 声明 text / post |
| Discord | 纯文本 `content` | 仅声明 text，未声明 embed |
| Bark | `title` + `body` 纯文本 | 仅文本能力 |
| Webhook | JSON 事件体（不变） | advanced |
| 个人微信 | `text` 纯文本（不变） | 仅文本 |
| 中国移动新消息 | `text` + `title` 纯文本（不变） | 仅 text / media |

文案固定为 `OnPush 测试：通知渠道连通性` + 通道名 + 时间，富格式里补加粗与指向 `https://push.outtw.com` 的链接。时间沿用原来的 `toLocaleString("zh-CN")`，补上 `timeZone: "Asia/Singapore"`，与项目时区口径一致。

Discord 按定版“先核对 templates，有则用”处理：`lib/channels/discord.ts` 只声明了 `text` 模板，没有 embed 模板，所以保持纯文本。要 embed 得先在通道类里声明 embed 模板，本线不做。

## 验证

- `npx tsc --noEmit` 0 错误。
- `pnpm build` 通过（`BUILD_EXIT=0`）。
- `npx vitest run` 2 个文件 36 条测试全过。新增的单测里有一条按 templates 逐项核对：各通道构造出的消息扁平化后，每个字段路径都必须落在该通道某个已声明模板的 `fields` 里；另针对钉钉 markdown、Telegram HTML（含转义）、飞书 post 段落结构做了逐字段断言。
- 本地 dev（`next dev` + 全新本地 D1，`drizzle/` 全量迁移 0000–0014 应用）实测：注册本地账号登录，建 dingtalk / wecom / feishu / discord / bark / webhook 六个通道指向本地捕获服务，逐个调 `/api/channels/:id/test`，抓到的实际出站体：

钉钉：

```json
{"msgtype":"markdown","markdown":{"title":"OnPush 测试：通知渠道连通性","text":"### OnPush 测试：通知渠道连通性\n\n**通道**：本地测试-dingtalk\n\n**时间**：2026/12/11 00:11:22\n\n[打开 OnPush 控制台](https://push.outtw.com)"}}
```

飞书：

```json
{"msg_type":"post","content":{"post":{"zh_cn":{"title":"OnPush 测试：通知渠道连通性","content":[[{"tag":"text","text":"通道：本地测试-feishu","style":["bold"]}],[{"tag":"text","text":"时间：2026/12/11 00:11:22"}],[{"tag":"a","text":"打开 OnPush 控制台","href":"https://push.outtw.com"}]]}}}}
```

Discord / Bark / Webhook 三路抓到的仍是纯文本与 JSON 事件体，字段与改动前一致。

- Telegram、企业微信应用、中国移动新消息、个人微信在本地截不到出站请求（Telegram 固定打 `api.telegram.org`，企微应用要先换 `qyapi` token，后两者有各自的网关依赖），这四种以单测断言 + 构造体打印核对，Telegram 构造为：

```json
{"text":"<b>OnPush 测试：通知渠道连通性</b>\n通道：<b>本地测试</b>\n时间：2026/12/11 00:11:29\n<a href=\"https://push.outtw.com\">打开 OnPush 控制台</a>","parse_mode":"HTML","disable_notification":false}
```

## 与 QQ 线的协调

开工时核对：`origin/main` 的 `lib/channels/test-payload.ts` 没有 QQ 用例，`lib/channels/index.ts` 的 `CHANNEL_TYPES` 里也没有 QQ；`feat/qq-channel` 分支当时还没有自己的提交（指向 main）。

本线无法补 QQ 用例——引用不存在的 `CHANNEL_TYPES.QQ` 会编译失败。QQ 只有文本能力，QQ 线加 QQ 类型时在同一文件里补一个 text 用例即可；本线的 switch 对未知类型仍抛 `unsupported_channel_type`，漏补会被 default 分支和单测暴露。两线同改该文件时按 rebase 解决，不另起分支。

## 缺口

- 线上真实渲染未验：需要 Roye 在真实钉钉 / 企业微信 / 企业微信应用 / Telegram / 飞书 / Discord / Bark 通道上点一次“测试”看渲染效果。本线验到的只是出站请求体与各通道官方文档、模板声明一致。
- Discord 保持纯文本（模板未声明 embed），要 embed 需先加模板声明。
- 测试消息时间从 UTC 改为新加坡时间，线上渲染出的时间会是 SGT。

DONE
