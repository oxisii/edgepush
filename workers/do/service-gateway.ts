import { DurableObject } from "cloudflare:workers"
import { runAlarmSafely } from "./alarm-guard"

// 两个网关 DO 的基类。按需连接模式：唤醒不等于在线，alarm 只做不出错的自检
// （默认用于驱动持久化待发队列的到期重试），不再用于保活重连。
export abstract class ServiceGatewayDO extends DurableObject<CloudflareEnv> {
  protected readonly state: DurableObjectState
  protected readonly env: CloudflareEnv

  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env)
    this.state = ctx
    this.env = env
    ctx.blockConcurrencyWhile(async () => {
      const alarm = await ctx.storage.getAlarm()
      if (alarm == null) {
        await ctx.storage.setAlarm(Date.now() + 30_000)
      }
    })
  }

  abstract serviceName(): string

  // 自检钩子：子类实现（如处理到期的待发重试）。允许抛错，由 alarm 兜底吞掉
  protected abstract runSelfCheck(): Promise<void>

  protected gatewayRuntime(): {
    env: CloudflareEnv
    storage: DurableObjectStorage
    waitUntil(promise: Promise<unknown>): void
  } {
    return {
      env: this.env,
      storage: this.state.storage,
      waitUntil: (promise) => this.state.waitUntil(promise),
    }
  }

  protected gatewayHostBindings(): {
    serviceName(): string
    json(data: unknown, status?: number): Response
    errorMessage(error: unknown): string
  } {
    return {
      serviceName: () => this.serviceName(),
      json: (data, status = 200) => this.json(data, status),
      errorMessage: (error) => this.errorMessage(error),
    }
  }

  protected json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    })
  }

  protected errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  async alarm(): Promise<void> {
    // 自检出错只记录不抛出，避免额度耗尽之类的错误被 alarm 反复放大
    await runAlarmSafely(
      () => this.runSelfCheck(),
      (error) => this.onAlarmError(error),
    )
    try {
      await this.state.storage.setAlarm(Date.now() + 5 * 60_000)
    } catch {}
  }

  protected onAlarmError(_error: unknown): void {}
}
