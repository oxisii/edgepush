# 接口行菜单「复制接口链接」改「复制链接」

分支 `fix/endpoint-copy-link-label`，工作树 `/data/workspace/onpush-copy-link-label`。基底 `origin/main` `1fdeb4d`，开工时已是最新，未 rebase。改动范围按 Roye 2026-12-11 19:58 的菜单截图定稿。

## 改动

| 文件 | 变更 |
| --- | --- |
| `components/endpoint-table.tsx` | 行菜单首项文案「复制接口链接」→「复制链接」；同处复制成功提示「接口链接已复制」→「链接已复制」 |

复制行为本身未动：`handleCopyLink` 仍写 `` `${window.location.origin}/api/push/${endpoint.id}` ``，图标仍为 `Link2`，失败提示仍为「复制失败，请手动复制」，菜单项顺序仍为 复制链接 / 测试推送 / 设置 / 删除。测试推送、设置、删除三项未动；MCP 密钥的「复制密钥」未动。

全仓 `grep`「复制接口链接」「接口链接」：除历史报告（`REPORT-MOBILE-LISTS.md`、`REPORT-MOBILE-LISTS-APPEND.md` 等）外，源码里已无残留。

## 验收

- `tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建通过（`EXIT:0`）。
- `pnpm test`（vitest 全量）：11 个测试文件、164 个测试全通过。
- 本地 dev（`next dev --turbopack` :3102 + 本地 D1）用 Playwright/Chromium 实测，脚本 `/tmp/verify-copy-link.mjs`、`/tmp/verify-mcp.mjs`，截图 `/tmp/copy-link-shots/`：
  - 接口行菜单项：`["复制链接","测试推送","设置","删除"]`，首项文案为「复制链接」。
  - 点按首项后 `navigator.clipboard.readText()` = `http://127.0.0.1:3102/api/push/FXJ5HvYhmrSX9zsk`，与 `/api/endpoints` 返回的该接口 id 一致。
  - toast 文案：「链接已复制」，与菜单文案一致。
  - MCP 密钥行菜单项：`["复制密钥","修改名字","修改权限","重新生成","删除"]`，未受影响。

## 说明

- 本地 dev 所需的 `wrangler.jsonc`、`.dev.vars`、`.env.local`、`.wrangler/` 从主 checkout 拷贝（均在 `.gitignore` 内），验收后已删除；拷贝过来的本地 D1 缺 `endpoint_channels` 表，按仓库已有迁移对本地库应用了 0013–0018，仅本地生效，未创建新迁移、未触碰生产 D1、未写任何生产数据。
- 截图与验收脚本未入库，只在 `/tmp` 留作证据。
- 未新增注释、无 TODO 或过渡说明。
- 未合 main、未部署，合并与部署由协调员做。

DONE
