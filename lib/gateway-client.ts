import { getCloudflareContext } from "@opennextjs/cloudflare"

export function gatewayEnv(): CloudflareEnv {
  const { env } = getCloudflareContext()
  return env as CloudflareEnv
}

export interface GatewayClientOptions<TCredentials> {
  internalBase: string
  bindingName: string
  prefix: string
  bindingOf: (env: CloudflareEnv) => DurableObjectNamespace | undefined
  applyAuth: (headers: Headers, credentials: TCredentials) => void
}

export function createGatewayClient<TCredentials>(options: GatewayClientOptions<TCredentials>) {
  const stubOf = (channelId: string, env?: CloudflareEnv): DurableObjectStub => {
    const target = env ?? gatewayEnv()
    const binding = options.bindingOf(target)
    if (!binding) {
      throw new Error(
        `${options.bindingName} Durable Object 绑定不存在，请检查 wrangler.jsonc 中的 durable_objects 配置`,
      )
    }
    return binding.get(binding.idFromName(`${options.prefix}-${channelId}`))
  }
  const fetchGateway = async (
    channelId: string,
    credentials: TCredentials,
    path: string,
    init?: RequestInit,
    env?: CloudflareEnv,
  ): Promise<Response> => {
    const stub = stubOf(channelId, env)
    const headers = new Headers(init?.headers)
    options.applyAuth(headers, credentials)
    return stub.fetch(`${options.internalBase}${path}`, { ...init, headers })
  }
  const pushJson = async (
    channelId: string,
    credentials: TCredentials,
    path: string,
    payload: unknown,
    env?: CloudflareEnv,
  ): Promise<unknown> => {
    const response = await fetchGateway(
      channelId,
      credentials,
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      env,
    )
    return response.json()
  }
  return { stubOf, fetchGateway, pushJson }
}
