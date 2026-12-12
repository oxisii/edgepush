export function redactUrlCredentials(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return url
  }
  if (parsed.username === "" && parsed.password === "" && parsed.search === "") {
    return url
  }
  parsed.username = ""
  parsed.password = ""
  parsed.search = ""
  return parsed.toString()
}
