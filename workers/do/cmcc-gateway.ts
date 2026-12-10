import { ServiceGatewayDO } from "./service-gateway"
import { CmccConnection, type CmccHost, type CmccRuntime } from "./cmcc/connection"
import { handleFetch } from "./cmcc/router"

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

  protected async ensureAlive(): Promise<void> {
    await this.connection.ensureConnected()
  }

  async fetch(request: Request): Promise<Response> {
    return await handleFetch(this.host, request)
  }
}
