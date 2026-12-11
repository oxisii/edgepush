# REPORT-BARK-COMPAT

## 结果

Bark 协议兼容（/bark 前缀）全部实现：本地 dev + 本地 D1 + 本地 echo webhook 渠道实测通过，`tsc --noEmit` 0 错误、`pnpm build` 通过、vitest 16 文件 217 用例全过（含新增 `tests/bark-compat.test.ts`），lint 无新增告警。未改任何现有路由与行为，无 D1 迁移。

## 改了什么

### 新增路由

- `app/bark/ping/route.ts`：`GET /bark/ping` → `{"code":200,"message":"pong","timestamp":...}`
- `app/bark/healthz/route.ts`：`GET /bark/healthz` → `{"code":200,"message":"ok","timestamp":...}`
- `app/bark/push/route.ts`：`POST /bark/push`，JSON 里 `device_key` 填推送接口 id，`title`/`body` 及其余 Bark 参数（`subtitle`、`group`、`sound`、`icon`、`url`、`level`、`badge`、`copy`、`autoCopy`、`isArchive` 等）透传进模板变量
- `app/bark/[endpointId]/[...segments]/route.ts`：一段动态段为正文（`GET /bark/:endpointId/:body`），两段为标题加正文（`GET /bark/:endpointId/:title/:body`），超过两段返回 404 信封；查询参数（`group`、`sound`、`level` 等）同样透传

路由优先级：`/bark/push`、`/bark/ping`、`/bark/healthz` 是静态段，优先于 `[endpointId]` 动态段，不会被吞掉（实测 `GET /bark/push` 返回 405，POST 正常进推送）。同级动态段 Next 要求 slug 名一致，`[body]` 与 `[title]` 不能并存，因此两段/三段合到一个 catch-all 路由里按段数分发。

### 新增 lib/bark-compat.ts

- `buildBarkPayload`：归一化 Bark 参数，剔除 `device_key` 与空值，`title` 为空视为未提供，`text` 镜像 `body`，body 缺失或空白报参数错误；数字/布尔参数原样保留
- `decodeBarkSegment`：路径段 `decodeURIComponent`，非法编码序列回退原值
- `pushBarkPayload`：复用 `lib/push.ts` 的 `sendToEndpoint`（与 `POST /api/push/:id` 同一模板插值与多通道分发路径），来源类型 `bark`、来源标识为接口名
- Bark 信封：成功 `{"code":200,"message":"success","timestamp":...}`；接口不存在 404、接口停用 403、参数错误 400、发送失败 500，`code` 与 HTTP 状态一致

### 来源标识

`PUSH_SOURCE_TYPES` 增加 `bark`（SQLite text 列，无迁移）；推送历史页来源下拉与列表标签加「Bark」；MCP `list_push_history` 的 `sourceType` 枚举与描述同步加上 bark。控制台其余页面与 MCP 其他行为未动。

### README

功能概览加 Bark 兼容说明：路由列表、device_key 填法、服务器地址填 `https://<你的域名>/bark`、参数透传与探活端点。

## 验证命令与结果

- `node_modules/.bin/tsc --noEmit`：0 错误
- `pnpm build`：通过，`/bark/[endpointId]/[...segments]`、`/bark/healthz`、`/bark/ping`、`/bark/push` 四条路由注册
- `node_modules/.bin/vitest run`：16 文件 217 用例全过
- `next lint`：仅存量 warning，无新增
- 本地实测（`pnpm dev` + 本地 D1 `wrangler d1 migrations apply edgepush --local` + 本地 echo webhook 渠道 `http://127.0.0.1:3999/echo`）：
  - `GET /bark/ping`、`GET /bark/healthz`：200，Bark 信封
  - `GET /bark/:id/:title/:body`（中文 URL 编码 + `group/sound/level/url/icon/badge` 查询参数）：echo 收到的模板渲染含解码后的标题正文与全部透传参数，响应 `{"code":200,"message":"success",...}`
  - `GET /bark/:id/:body`：只有正文时 `${body.title}` 渲染为空、`text` 等于正文
  - `POST /bark/push`（device_key + title/body + subtitle/group/sound/level/badge=7/autoCopy/isArchive/url/icon）：全部透传，数字布尔原样进模板
  - 错误信封：接口不存在 404「推送接口不存在」、接口停用 403「推送接口已禁用」、缺 device_key 400、缺 body 400、非法 JSON 400、空 body 段 400、四段路径 404「路径不存在」
  - 推送历史：Bark 推送 `source_type=bark`、来源标识为接口名；回归推送仍为 `endpoint`
  - 回归：`POST /api/push/:id`（200「推送成功」）、`GET /:key/:title/:body`（`{"code":0,...}`）、`POST /api/opush/:key` 均与改动前一致，echo 内容不变

## 已知边界

- `GET /bark/push` 无 GET 处理器，返回 405；Bark 客户端按规范走 POST
- 两段式 GET 的标题留空时模板里 `${body.title}` 渲染为空字符串，与现有 safeInterpolate 回退一致
- `badge`、`autoCopy` 等参数只透传进模板变量，不做 Bark App 端语义处理（由接口模板决定输出）
- 推送历史 `title` 列沿用 `extractPushContent` 从渲染后消息提取，webhook 类模板标题在 body 字符串内，因此可能为 null，与现有行为一致
- 本地验证数据只写入本地 D1（miniflare sqlite），未触碰远程/生产 D1，未向真实渠道发推送

DONE
