import { normalizeRsshubBaseUrl } from "./rsshub"

/**
 * RSSHub 实例配置：从 Worker 环境变量读取（部署时由仓库机密
 * RSSHUB_BASE_URL / RSSHUB_ACCESS_KEY 注入），不再落 D1。
 * 密钥只用于出站请求；任何接口、日志都不返回或打印密钥原文
 * 与带密钥的完整地址。
 */

export interface RsshubConfig {
  /** 已归一化的实例地址（无尾部斜杠、带协议头） */
  baseUrl: string
  accessKey: string | null
}

export interface RsshubEnvLike {
  RSSHUB_BASE_URL?: string
  RSSHUB_ACCESS_KEY?: string
}

export const RSSHUB_NOT_CONFIGURED_MESSAGE =
  "RSSHub 实例未配置：请在 GitHub 仓库机密里添加 RSSHUB_BASE_URL（实例配了 ACCESS_KEY 时再加 RSSHUB_ACCESS_KEY）并重新部署"

/** 读注入的配置；未注入或地址无效返回 null（不抛错、不打印地址） */
export function readRsshubConfig(env: RsshubEnvLike): RsshubConfig | null {
  const raw = env.RSSHUB_BASE_URL
  if (!raw || !raw.trim()) return null
  try {
    return {
      baseUrl: normalizeRsshubBaseUrl(raw),
      accessKey: env.RSSHUB_ACCESS_KEY?.trim() || null,
    }
  } catch {
    console.warn("[rsshub] RSSHUB_BASE_URL 注入的地址无效，按未配置处理")
    return null
  }
}
