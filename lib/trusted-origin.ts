export function trustedOrigin(fallback: string): string {
  const configured = process.env.AUTH_URL?.trim()
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      return fallback
    }
  }
  return fallback
}
