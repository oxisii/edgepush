export async function createResource<T>(url: string, data: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw new Error("创建失败")
  }

  return res.json() as Promise<T>
}

export async function updateResource<T>(url: string, data: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })

  if (!res.ok) {
    throw new Error("更新失败")
  }

  return res.json() as Promise<T>
}

export async function deleteResource(url: string): Promise<void> {
  const res = await fetch(url, {
    method: "DELETE",
  })

  if (!res.ok) {
    throw new Error("删除失败")
  }
}
