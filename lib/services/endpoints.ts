import { Endpoint, NewEndpoint } from "@/lib/db/schema/endpoints"
import { generateExampleBody } from "../generator"
import { createResource, deleteResource, updateResource } from "@/lib/services/crud"

const API_URL = "/api/endpoints"

export async function createEndpoint(data: NewEndpoint) {
  return createResource<Endpoint>(API_URL, data)
}

export async function updateEndpoint(id: string, data: Partial<NewEndpoint>) {
  return updateResource<Endpoint>(`${API_URL}/${id}`, data)
}

export async function deleteEndpoint(id: string) {
  await deleteResource(`${API_URL}/${id}`)
}

export async function testEndpoint(id: string, rule: string) {
  const exampleBody = generateExampleBody(rule)
  const res = await fetch(`/api/push/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(exampleBody),
  })

  if (!res.ok) {
    const error = await res.json() as { message?: string }
    throw new Error(error.message || "测试失败")
  }

  return res.json()
}

export async function getEndpoints() {
  const response = await fetch(API_URL)
  if (!response.ok) {
    const error = await response.json() as { error: string }
    throw new Error(error.error || '获取推送接口失败')
  }
  return response.json()
}
