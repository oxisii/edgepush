import { describe, expect, it } from "vitest"
import { DEFAULT_PROJECT_NAME, resolveProjectName } from "../scripts/deploy"

describe("resolveProjectName", () => {
  it("未设置 PROJECT_NAME 时走代码默认", () => {
    expect(resolveProjectName(undefined)).toBe("onpush")
    expect(DEFAULT_PROJECT_NAME).toBe("onpush")
  })

  it("空字符串走代码默认", () => {
    expect(resolveProjectName("")).toBe(DEFAULT_PROJECT_NAME)
  })

  it("纯空格走代码默认", () => {
    expect(resolveProjectName("   ")).toBe(DEFAULT_PROJECT_NAME)
    expect(resolveProjectName("\t\n ")).toBe(DEFAULT_PROJECT_NAME)
  })

  it("自定义值覆盖默认", () => {
    expect(resolveProjectName("my-worker")).toBe("my-worker")
  })

  it("带空格的自定义值去掉首尾空格后覆盖默认", () => {
    expect(resolveProjectName("  my-worker  ")).toBe("my-worker")
  })
})
