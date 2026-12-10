import { ServiceGatewayDO } from "./service-gateway"
import { QqConnection, type QqHost, type QqRuntime } from "./qq/connection"
import { handleFetch } from "./qq/router"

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

  protected async ensureAlive(): Promise<void> {
    await this.connection.ensureConnected()
  }

  async fetch(request: Request): Promise<Response> {
    return await handleFetch(this.host, request)
  }
}
