# 小修补报告：通知渠道操作菜单「测试推送」→「测试」

分支 `fix/test-label`，基底 `origin/main` @ `cbd0b10`。

## 改动

- `components/channel-table.tsx:201`：操作下拉菜单项文案 `测试推送` → `测试`。
  该菜单就是 Roye 截图里那一项，三项为：测试 / 编辑（`ChannelDialog mode="edit"`）/ 删除（红色）。
  只改文案，未改 `handleTest`、未改 `DropdownMenuItem` 的 onClick / disabled / loading 图标逻辑，未加注释。

## 全仓「测试推送」出现处核对

| 位置 | 内容 | 处理 |
| --- | --- | --- |
| `components/channel-table.tsx:201` | 通知渠道列表操作菜单项文案 | **改为「测试」** |
| `components/channel-table.tsx:108` | toast 描述「请启用通知渠道后再测试推送」 | 不动（不是该菜单项） |
| `components/channel-table.tsx:121` | toast 标题「测试推送失败」 | 不动（不是该菜单项） |
| `components/endpoint-table.tsx:299` | 接口列表操作菜单项「测试推送」 | 不动（不同页面，任务只要求通知渠道列表） |
| `components/endpoint-group-table.tsx:221` | 接口分组列表操作菜单项「测试推送」 | 不动（不同页面） |
| `lib/services/channels.ts:52` | 错误信息 fallback「测试推送失败」 | 不动（机器/错误字段） |
| `lib/services/endpoint-groups.ts:111` | 错误信息 fallback「测试推送失败」 | 不动（机器/错误字段） |
| `README.md:13` | 文档描述「渠道列表支持 测试推送」 | 不动（文档，非菜单文案） |
| `REPORT-RENAME-ONPUSH.md:46` | 上一轮报告的历史记录 | 不动（历史记录） |

未触碰任何测试接口路由、测试载荷字段、API 参数、变量名。

## 实测

- `npx tsc --noEmit`：通过，退出码 0，无输出。
- `pnpm build`：通过，退出码 0，`next build` 正常产出全部路由（含 `/channels`）。
- `node_modules` 未重新安装，从 `/data/workspace/edgepush/node_modules` 软链（两者 `package.json` 与 `pnpm-lock.yaml` 完全一致）。

DONE
