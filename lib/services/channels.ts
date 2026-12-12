import { Channel, ChannelFormData } from "@/lib/db/schema/channels"
import { createResource, deleteResource, updateResource } from "@/lib/services/crud"

const API_URL = "/api/channels"

export async function createChannel(data: ChannelFormData) {
  return createResource<Channel>(API_URL, data)
}

export async function updateChannel(id: string, data: Partial<ChannelFormData>) {
  return updateResource<Channel>(`${API_URL}/${id}`, data)
}

export async function deleteChannel(id: string) {
  await deleteResource(`${API_URL}/${id}`)
}

export async function testChannel(id: string) {
  const res = await fetch(`${API_URL}/${id}/test`, { method: "POST" })
  const data = (await res.json()) as {
    ok: boolean
    error?: string
    message?: string
  }

  if (!res.ok || !data.ok) {
    const err = new Error(data.message || data.error || "测试推送失败")
    ;(err as Error & { code?: string }).code = data.error
    throw err
  }

  return data
}
