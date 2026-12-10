import { DurableObject } from "cloudflare:workers"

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

  protected abstract ensureAlive(): Promise<void>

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
    try {
      await this.ensureAlive()
    } catch (error) {
      this.onAlarmError(error)
    } finally {
      await this.state.storage.setAlarm(Date.now() + 5 * 60_000)
    }
  }

  protected onAlarmError(_error: unknown): void {}
}
