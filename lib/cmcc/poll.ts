import { CHANNEL_TYPES } from "@/lib/channels"
import { fetchCmccGateway } from "@/lib/cmcc/gateway"
import { pollShortConnectChannels } from "@/lib/gateway-poll"

export async function pollCmccChannels(env: CloudflareEnv) {
  await pollShortConnectChannels(env, {
    type: CHANNEL_TYPES.CMCC,
    logTag: "cmcc_poll",
    callOf: (channel) => {
      const apiKey = String(channel.secret || "").trim()
      if (!apiKey) return null
      return (path, init) => fetchCmccGateway(channel.id, apiKey, path, init, env)
    },
  })
}
