import { ServiceGatewayDO } from "./service-gateway"
import { CmccConnection, type CmccHost, type CmccRuntime } from "./cmcc/connection"
import { handleFetch } from "./cmcc/router"
import { sendMedia, sendText } from "./cmcc/outbound"
import { processDueSends, type PendingSend } from "./send-queue"

export class CmccGateway extends ServiceGatewayDO {
  readonly connection: CmccConnection
  private readonly host: CmccHost

  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env)

    const runtime: CmccRuntime = {
      env: this.env,
      storage: this.state.storage,
      waitUntil: (promise) => this.state.waitUntil(promise),
    }
    this.connection = new CmccConnection(runtime)
    ctx.blockConcurrencyWhile(async () => {
      await this.connection.loadApiKey()
    })
    this.host = {
      ...runtime,
      connection: this.connection,
      serviceName: () => this.serviceName(),
      json: (data, status = 200) => this.json(data, status),
      errorMessage: (error) => this.errorMessage(error),
    }
  }

  serviceName(): string {
    return "cmcc-message-gateway"
  }

  protected onAlarmError(error: unknown): void {
    this.connection.lastError = this.errorMessage(error)
  }

  // alarm 自检：只处理到期的持久化待发队列，不做保活重连；出错由基类兜底不抛异常
  protected async runSelfCheck(): Promise<void> {
    await processDueSends(this.host, (item: PendingSend) => this.sendPending(item))
  }

  private async sendPending(item: PendingSend): Promise<void> {
    if (item.kind === "media" && item.media) {
      await sendMedia(this.connection, item.media as Parameters<typeof sendMedia>[1])
      return
    }
    await sendText(this.connection, item.to, String(item.content ?? ""))
  }

  async fetch(request: Request): Promise<Response> {
    return await handleFetch(this.host, request)
  }
}
