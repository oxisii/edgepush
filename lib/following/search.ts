import { stripPlatformSuffix } from "./name"

export function matchesNameQuery(name: string, query: string): boolean {
  const keywords = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (keywords.length === 0) return true
  const haystack = `${name} ${stripPlatformSuffix(name)}`.toLowerCase()
  return keywords.every((keyword) => haystack.includes(keyword))
}

export function filterFollowingsByName<T extends { name: string }>(items: T[], query: string): T[] {
  if (query.trim() === "") return items
  return items.filter((item) => matchesNameQuery(item.name, query))
}
