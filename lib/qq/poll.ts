import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchQqGateway } from "@/lib/qq/gateway"
import { pollShortConnectChannels } from "@/lib/gateway-poll"

export async function pollQqChannels(env: CloudflareEnv) {
  await pollShortConnectChannels(env, {
    type: CHANNEL_TYPES.QQ,
    logTag: "qq_poll",
    callOf: (channel) => {
      const credentials = {
        appId: String(channel.botToken || "").trim(),
        appSecret: String(channel.secret || "").trim(),
      }
      if (!credentials.appId || !credentials.appSecret) return null
      return (path, init) => fetchQqGateway(channel.id, credentials, path, init, env)
    },
  })
}
