# REPORT-TG-BUTTON：TG 面板按钮改「设置菜单」+ 测试指令进菜单 + 菜单按密钥档位动态展示

分支 `fix/tg-button-label`，工作树 `/data/workspace/onpush-tg-button`，本轮已 rebase 到 `origin/main` `f596328`（含 PR #77 双向指令、PR #78 通道绑定 MCP 密钥授权）。未动主 checkout `/data/workspace/edgepush` 的分支，未合 main、未部署。

## 0. Rebase 与冲突处理

`git rebase origin/main` 两个提交各冲突一处，两边功能都保留：

| 文件 | 冲突内容 | 处理 |
| --- | --- | --- |
| `lib/commands/parser.ts` | main 的指令名 `testpush` 与本分支的 `test` 是同一件能力（向当前通道发一条测试推送） | 统一成 `test`：`COMMAND_NAMES` 用 `test`，`TEST_WORDS` 合并成 `测试 / 测试推送 / 测试推送一下 / test / testpush / test push`，删掉独立的 `TESTPUSH_WORDS`，`commandDisplayName` 给「测试」，`helpText()` 保留「测试：向本通道发一条测试推送」 |
| `lib/commands/context.ts` | AI 提示词的指令行、口语示例、JSON 枚举各一份 | 合成一份：`- test 测试：向当前渠道发一条测试推送`，示例「发个测试看看」「测试下推送」「发条测试推送」「test push」都映射 `test`，枚举里只有 `test` |
| `lib/commands/execute.ts` | main 的 `case "testpush"` 只回一句「测试推送已从…发出」（不真发），本分支的 `case "test"` 走 `sendChannelMessage` 真发 | 保留 `case "test"`，删掉 `case "testpush"` |
| `lib/commands/engine.ts` | main 加了档位门禁与绑定流程，本分支那版加了 `recordInbound` 入站记录 | 保留完整绑定/门禁流程，把 `recordInbound` 调用放进 `processInboundText` 开头并传 `now` |
| `tests/channel-key-bindings.test.ts` | `commandAllowedForTier("testpush", "push")` | 改 `"test"`，档位门禁断言不变、仍为 true |
| `tests/channel-status.test.ts` | 入站记录用例的 db stub 缺 `channelKeyBindings` / `mcpKeys` | stub 补这两张表（未绑定发送方本来就走绑定查询） |

`testpush` 现在只是解析别名，不再是指令名；database、面板、菜单里没有别处依赖这个字符串。

## 1. 按钮文案

| 文件 | 变更 |
| --- | --- |
| `components/channel-form/telegram-fields.tsx` | 双向指令区块按钮 `设置 webhook 与指令菜单` → `设置菜单` |
| 同上 | ⓘ 说明首句改为「点「设置菜单」会把 webhook 指到本通道专属地址并带上密钥，同时注册原生指令菜单，两件事一并完成」，菜单清单补「测试」，本轮再加一句「菜单按会话绑定的密钥档位显示：未绑定只有绑定与帮助，绑定推送档少几项，绑定全部档才全」 |

按钮只改文案：`onClick={setupWebhook}`、loading 图标、`disabled`、`variant/size` 全部未动，接口 `/api/telegram/webhook/setup` 未动。

## 2. 全站按钮文案核查

用脚本扫了 `components/` 与 `app/` 下所有 `Button` / `button` / `DropdownMenuItem` / `AlertDialogAction` / `AlertDialogCancel` 的文字节点（含条件表达式里的字符串），逐个看：

| 位置 | 原样 | 处理 |
| --- | --- | --- |
| `channel-form/telegram-fields.tsx` | 设置 webhook 与指令菜单 | 改「设置菜单」（Roye 定） |
| `channel-form/weixin-fields.tsx` | 发送测试消息 | 改「测试」，与 QQ / CMCC / TG 面板、通知渠道列表同一个词 |
| `endpoint-table.tsx` 行菜单 | 测试推送 | 改「测试」 |
| `endpoint-dialog.tsx` 页脚 | 测试推送 | 改「测试」 |
| `channel-form/telegram-fields.tsx` | 删除 webhook、获取会话 ID、刷新状态 | 不动 |
| `profile/profile-manager.tsx` | 撤销其他会话、上传图片、恢复默认 | 不动 |
| 其余（取消/提交/保存/创建/删除/编辑/设置/关闭/注册/继续/解绑/撤销/清空/确认…） | 2–4 字 | 不动 |

判断口径：**动词 + 唯一的对象**（删除 webhook、获取会话 ID）或**与同级动作靠对象区分的**保留对象名；只有本来全站就有更短同义词的（测试推送 → 测试），以及一次做两件事的（设置 webhook 与指令菜单），才收成最短名词。全站没有带括号限定词的按钮文案，「括号限定词不显示在按钮上」没有命中项。

## 3. 测试指令

- `lib/commands/parser.ts`：`test` 为正式指令名，词表见第 0 节；`/test`、`/test@机器人` 归一化后同样命中
- `lib/commands/execute.ts`：`case "test"` 按 `channelId + userId` 取本通道行，用面板测试同一条路径 `buildChannelTestMessage` → `sendChannelMessage` 发一条测试推送，回「测试推送已发出」；拿不到通道回「没找到本通道，测试推送未发送」/「本通道测试需要在渠道里使用」，异常回「测试推送发送失败：<原因>」（原因自带句号时去掉）
- `lib/commands/context.ts`：AI 提示词与 JSON 枚举都只有 `test`
- `app/(console)/settings/settings-manager.tsx`：AI 识别的 ⓘ 里精确指令清单含「测试」

其他指令渠道（个人微信 / QQ / CMCC / Claw 共用 `processInboundText`）没有平台侧菜单注册入口，菜单就是 `helpText()`，所以 `/test`、`测试`、自然语言在四个渠道一起生效。

## 4. TG 菜单按绑定密钥档位动态展示

新增 `lib/telegram/menu.ts`，菜单只有一个数据源，档位过滤复用 `commandAllowedForTier`：

| 访问档位 | 菜单 |
| --- | --- |
| 未绑定（`unbound`） | `/bind 绑定 MCP 密钥`、`/help 查看全部指令` |
| 推送档（`push`） | help、status、monitors、ack、test（静默、恢复、追踪被档位门禁挡掉，菜单里也不给） |
| 全部档（`full`）/ 渠道接收人本人（`owner`） | help、status、monitors、following、ack、mute、resume、test |

- `lib/telegram/api.ts`：`setMyCommands` 支持 `scope`，新增 `deleteMyCommands`（`scope` 缺省即默认域）。`TELEGRAM_COMMAND_MENU` 挪进 `menu.ts`
- `lib/telegram/webhook.ts`：点「设置菜单」注册的是默认域菜单，内容改成未绑定那套（bind + help），因为 bot 刚接上时谁都还没绑定
- `lib/commands/engine.ts`：`InboundOutcome` 增加 `access`（`owner` / `unbound` / `push` / `full`）。绑定成功回 `key.tier`，绑定中/绑定失败/被锁/陌生人回 `unbound`，接收人本人与已绑定会话分别回 `owner` 与档位
- `lib/telegram/inbound.ts`：每条入站处理完调 `syncTelegramChatMenu`，用 `setMyCommands` 的 `{ type: "chat", chat_id }` 只改该会话；未绑定或被拒的会话改用 `deleteMyCommands` 撤掉会话级菜单，退回默认域
- 省调用：会话级菜单状态记在 `app_settings` 单键 `telegram_menu_access`（`{ "channelId:chatId": { access, at } }`，最多留 100 个会话，与 `command_last_inbound` 同样思路），档位没变就不重复调 Telegram
- 解绑与失效：面板授权列表删绑定（`DELETE /api/mcp-keys/bindings/[id]`）在删行后调 `resetTelegramChatMenu` 撤掉该会话菜单；密钥被停用或删除后 `getChannelKeyBinding` 返回 null，用户再发消息就落到未绑定分支并撤菜单
- 菜单注册失败只 `console.warn`，不影响指令回复与其他逻辑

## 5. 验证

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错误 |
| `npx vitest run` | 37 文件 / 502 例全通过（本轮新增 8 例菜单档位用例 + 4 例测试指令用例，合计 502） |
| 真浏览器（Playwright 驱动 Chromium，`next dev` + 本地 D1，脚本 `/tmp/onpush-ui-check/tg-menu-tier-check.mjs`，截图 `/tmp/tg-menu-shots/`） | 6/6 项通过 |
| 本地真实 route 实测 | `POST /api/telegram/webhook/rtch1`：陌生人 `帮助` 回 `handled:false`；绑定推送档 `状态`、全部档 `状态`、接收人本人 `帮助` 都回 `handled:true`，且各触发一次 chat scope 菜单同步（假 token 拿 401，被吞掉，回复照常） |

新增单测覆盖：三档菜单的命令清单（未绑定只有 bind/help、推送档没有 mute/resume/following、全部档与所有者给全 8 条）；绑定推送档的会话按 `scope: { type: "chat" }` 只给它那一份菜单且同档位第二次消息不重复注册；绑定全部档给全部菜单；接收人本人按所有者给全部菜单；未绑定会话与密钥被停用的会话都收到 `deleteMyCommands`（chat scope）且不发 `setMyCommands`；`setMyCommands` 失败时指令回复照常（回「可用指令」）；`/bind <全部密钥>` 绑定成功后立刻把该会话换成全部档菜单；菜单访问状态只占一个设置项且最多留 100 个会话。

浏览器实测要点：渠道编辑对话框里双向指令区块仍是「设置菜单 / 刷新状态 / 删除 webhook」；ⓘ 里新增的「菜单按会话绑定的密钥档位显示：未绑定只有绑定与帮助，绑定推送档少几项，绑定全部档才全」正常渲染，整段末句「重新点一次，通道先保存再设置」无句号；390px 下按钮文案一致、无横向溢出（`scrollWidth - innerWidth = 0`）；暗色与桌面截图齐全。本轮没对生产 bot 调 `setWebhook` / `setMyCommands` / `deleteMyCommands`。

## 6. 需要 Roye 做的

1. 已经设置过 webhook 的 bot 要在面板上**重新点一次「设置菜单」**：默认域菜单只在 `setMyCommands` 那一刻写入，不重设的话老菜单还在，且新菜单的 bind/help 默认态不会生效
2. 部署后在自己的 bot 里发一次「测试」或点 `/test`，确认本通道收到那条测试推送；再发「绑定」+ 密钥，确认菜单只剩该档位有的指令
3. 想在群里验证的话，群会话首次发消息时会自动被设成 `bind + help`，绑定后立刻换成对应档位

## 7. 偏离与说明

- `testpush` 保留为解析别名而不是第二条指令：main 已把它注册进 AI 提示词与菜单，两条同名同义的指令只会让帮助列表重复；指令名、展示名、JSON 枚举一律 `test`
- 面板「设置菜单」注册的是**默认域**菜单（未绑定那套）；会话级菜单由入站消息驱动改写。理由：bot 的会话在服务端不可能预先枚举，只有收到消息才知道 chat_id
- 会话级菜单状态缓存用单键 map + 100 条上限，而不是每个会话一行设置，避免陌生人刷消息把 `app_settings` 撑大
- 绑定流程中「开始绑定」这一步会把该会话临时退回默认菜单，绑定成功的下一条消息再换成档位菜单；两次操作是连续的两条回复，用户看不到多余动作
- 菜单同步失败（token 失效、Telegram 限流）只记 warn 日志，不写缓存，下条消息会重试
- `npx eslint` 在本工作树跑不起来：`eslint-plugin-react-hooks` 没装进硬链接的 `node_modules`（`eslint-config-next` 引用它），本轮改动是 `tsc` + `vitest` 把关，未新增或改动 lint 配置
- 本地验证用的 `wrangler.jsonc`、`.dev.vars`、`.env.local`、`.wrangler/`、`.next/` 都是临时产物（均在 `.gitignore` 内），验收后已删除；`node_modules` 未重装、未改动

DONE
