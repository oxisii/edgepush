import { ServiceGatewayDO } from "./service-gateway"
import { QqConnection, type QqHost, type QqRuntime } from "./qq/connection"
import { handleFetch } from "./qq/router"
import { processDueSends, type PendingSend } from "./send-queue"
import { MSG_SEQ_KEY } from "./qq/protocol"

export class QqGateway extends ServiceGatewayDO {
  readonly connection: QqConnection
  private readonly host: QqHost

  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env)

    const runtime: QqRuntime = {
      env: this.env,
      storage: this.state.storage,
      waitUntil: (promise) => this.state.waitUntil(promise),
    }
    this.connection = new QqConnection(runtime)
    ctx.blockConcurrencyWhile(async () => {
      await this.connection.loadCredentials()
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
    return "qq-bot-gateway"
  }

  protected onAlarmError(error: unknown): void {
    this.connection.lastError = this.errorMessage(error)
  }

  // alarm 自检：只处理到期的持久化待发队列（走 HTTP REST，不连网关）；出错由基类兜底不抛异常
  protected async runSelfCheck(): Promise<void> {
    await processDueSends(this.host, (item: PendingSend) => this.sendPending(item))
  }

  private async sendPending(item: PendingSend): Promise<void> {
    // 待发重试走主动消息通道，msg_seq 从持久化计数器取新号，避免被 QQ 去重
    const current = (await this.host.storage.get<number>(MSG_SEQ_KEY)) ?? 0
    const msgSeq = current + 1
    await this.host.storage.put(MSG_SEQ_KEY, msgSeq)
    await this.connection.sendC2cText(item.to, String(item.content ?? ""), { msgSeq })
  }

  async fetch(request: Request): Promise<Response> {
    return await handleFetch(this.host, request)
  }
}
