/**
 * 追踪条目名字里的平台标记处理。
 *
 * RSSHub 的订阅标题自带平台名，直接用标题当名字会带出来：
 * - Telegram：`{频道名} - Telegram Channel`（搜索标题还会前置 `"{关键词}" - `）
 * - YouTube：`{频道名} - YouTube`（直播为 `{频道名} - Live - YouTube`）
 * - X：`Twitter @{名字}`，平台名在前
 * - 路透：`{分类} | Reuters`
 * - App Store：`{应用名} - Apple App Store`
 *
 * 平台类型已经由列表的「类型」列给出，名字里不该再重复。新建时派生默认名字、
 * 展示（列表与设置面板）与推送文案共用本函数；数据库里的存值不动。
 */

/** 尾部平台标记：`{名字} - 平台名` / `{名字} | 平台名`，兼容长短中划线 */
const TRAILING_PLATFORM_RE =
  /^(.*?)\s*[-–—|]\s*(?:telegram channel|telegram|youtube channel|youtube|twitter|x|reuters|apple app store)\s*$/i

/** X 的前缀形态：`Twitter @名字` / `X @名字` */
const LEADING_X_RE = /^(?:twitter|x)\s*@\s*(\S.*)$/i

/** 平台标记最多叠加几层（搜索标题、直播等），防止异常输入死循环 */
const MAX_STRIP_DEPTH = 3

/**
 * 去掉名字末尾的平台标记，返回可以直接展示的名字（顺带去首尾空格）。
 * 没有平台标记的名字去掉首尾空格后原样返回；去完为空时不返回空名。
 */
export function stripPlatformSuffix(raw: string): string {
  const original = raw
  let name = raw.trim()
  if (!name) return original

  const leading = name.match(LEADING_X_RE)
  if (leading?.[1]) name = leading[1].trim()

  for (let depth = 0; depth < MAX_STRIP_DEPTH; depth += 1) {
    const match = name.match(TRAILING_PLATFORM_RE)
    const next = match?.[1]?.trim() ?? ""
    if (!next) break
    name = next
  }

  return name || original
}
