import { describe, expect, it } from "vitest"
import {
  CHANNEL_BADGE_ELLIPSIS_WIDTH,
  CHANNEL_BADGE_GAP,
  CHANNEL_BADGE_MIN_WIDTH,
  fitChannelBadges,
} from "@/lib/channel-badge-fit"

const options = {
  gap: CHANNEL_BADGE_GAP,
  ellipsisWidth: CHANNEL_BADGE_ELLIPSIS_WIDTH,
  minWidth: CHANNEL_BADGE_MIN_WIDTH,
}

describe("fitChannelBadges：一行动态适配", () => {
  it("没有通道时没有任何徽章", () => {
    expect(fitChannelBadges([], 220, options)).toEqual({
      widths: [],
      hiddenCount: 0,
      ellipsis: false,
    })
  })

  it("短名字全放得下就全显示，不截断不收省略号", () => {
    const widths = [40, 40, 40, 40]
    const fit = fitChannelBadges(widths, 220, options)
    expect(fit.widths).toEqual(widths)
    expect(fit.hiddenCount).toBe(0)
    expect(fit.ellipsis).toBe(false)
  })

  it("名字短就多显示几个：同一宽度下 6 个短名全显", () => {
    const widths = Array.from({ length: 6 }, () => 30)
    const fit = fitChannelBadges(widths, 220, options)
    expect(fit.widths).toHaveLength(6)
    expect(fit.ellipsis).toBe(false)
  })

  it("单个长名字在徽章内截断，用满可用宽度、不收省略号徽章", () => {
    const fit = fitChannelBadges([400], 220, options)
    expect(fit.widths).toEqual([220])
    expect(fit.hiddenCount).toBe(0)
    expect(fit.ellipsis).toBe(false)
  })

  it("多个长名字超宽时收成 … 徽章，并给省略徽章留位置", () => {
    const widths = [200, 200, 200]
    const fit = fitChannelBadges(widths, 220, options)
    expect(fit.ellipsis).toBe(true)
    expect(fit.widths).toHaveLength(1)
    expect(fit.hiddenCount).toBe(2)
    const used = fit.widths.reduce((sum, width) => sum + width, 0) +
      CHANNEL_BADGE_GAP * fit.widths.length +
      CHANNEL_BADGE_ELLIPSIS_WIDTH
    expect(used).toBeLessThanOrEqual(220)
  })

  it("放不下但剩余空间够一个短徽章时，该徽章截断、后续进省略", () => {
    const fit = fitChannelBadges([150, 150, 150], 220, options)
    expect(fit.ellipsis).toBe(true)
    expect(fit.widths).toHaveLength(1)
    expect(fit.hiddenCount).toBe(2)
    expect(fit.widths[0]).toBeGreaterThanOrEqual(CHANNEL_BADGE_MIN_WIDTH)
  })

  it("宽度不足一个最小徽章时全部进省略徽章", () => {
    const fit = fitChannelBadges([80, 80], 60, options)
    expect(fit.widths).toEqual([])
    expect(fit.hiddenCount).toBe(2)
    expect(fit.ellipsis).toBe(true)
  })

  it("缩放窗口：可用宽度变小时显示的徽章变少，变大时恢复", () => {
    const widths = [70, 70, 70]
    const wide = fitChannelBadges(widths, 320, options)
    const narrow = fitChannelBadges(widths, 120, options)
    expect(wide.widths).toHaveLength(3)
    expect(narrow.widths.length).toBeLessThan(3)
    expect(narrow.ellipsis).toBe(true)
    expect(fitChannelBadges(widths, 320, options)).toEqual(wide)
  })

  it("宽度随列宽走：同一组徽章在列宽变宽后全部显示，不受固定上限限制", () => {
    const widths = [84, 91, 95, 108, 36, 38]
    const natural = widths.reduce((sum, width) => sum + width, 0) + CHANNEL_BADGE_GAP * (widths.length - 1)
    const narrow = fitChannelBadges(widths, 176, options)
    expect(narrow.ellipsis).toBe(true)
    expect(narrow.hiddenCount).toBeGreaterThan(0)
    const wide = fitChannelBadges(widths, 534, options)
    expect(wide.widths).toEqual(widths)
    expect(wide.hiddenCount).toBe(0)
    expect(natural).toBeLessThanOrEqual(534)
    expect(fitChannelBadges(widths, natural, options)).toEqual(wide)
  })

  it("徽章之间的间距计入总宽", () => {
    const widths = [100, 100]
    expect(fitChannelBadges(widths, 206, options).widths).toEqual([100, 100])
    const tight = fitChannelBadges(widths, 200, options)
    expect(tight.widths).toHaveLength(2)
    expect(tight.hiddenCount).toBe(0)
    expect(tight.widths[1]).toBeLessThan(100)
  })
})
