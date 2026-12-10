# MCP 密钥菜单文案改动报告

## 分支与提交

- 仓库：`oxisii/onpush`
- 工作树：`/data/workspace/onpush-mcp-regen-label`
- 分支：`fix/mcp-regenerate-label`（基底 `origin/main` = `dade6d7`，未 rebase，基底即为最新）
- 本地提交：`9727478` fix: MCP 密钥菜单“重新生成密钥”改为“重新生成”
- 提交身份：`chuyiyue <92413270+chuyiyue@users.noreply.github.com>`（与要求一致）
- 未推分支、未建 PR、未合 main、未部署

## Diff 摘要

单文件单行改动，1 insertion / 1 deletion：

`app/(console)/mcp-keys/mcp-keys-manager.tsx`（第 255 行，⋯ 菜单重新生成项）

```diff
                       <DropdownMenuItem onClick={() => regenerate(item)}>
-                        重新生成密钥
+                        重新生成
                       </DropdownMenuItem>
```

未改动：
- `regenerate()` 逻辑与接口调用
- 确认弹窗文案 `重新生成「${item.name}」的密钥？旧密钥立即失效`
- 失败提示 `重新生成失败`
- 其他菜单项：复制密钥 / 修改名字 / 修改权限 / 删除
- `REPORT-MOBILE-LISTS-APPEND.md` 等历史报告文档

## 校验结果

- `npx tsc --noEmit`：exit 0，0 错误
- `pnpm build`：通过（next build 成功，`/mcp-keys` 页面正常产出，First Load JS 155 kB）
- `git status`：仅本报告文件为未跟踪（`?? REPORT-MCP-REGEN-LABEL.md`），代码改动已全部进入提交 `9727478`；构建产物 `.next/`、`tsconfig.tsbuildinfo`、`next-env.d.ts` 均被 gitignore
- 提交内容只含那 1 个源文件（`1 file changed, 1 insertion(+), 1 deletion(-)`），本报告未加入提交，可按需处理

## 待协调员处理

线上复验（`push.outtw.com` MCP 密钥页菜单项显示“重新生成”）、PR 合 main、部署、以及推一次 CMCC 通知，均未执行。

DONE
