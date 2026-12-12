export const AUTH_SESSION_MAX_AGE = 30 * 24 * 60 * 60

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
} as const

const SHORT_LIVED_MAX_AGE = 15 * 60

export function authCookies() {
  return {
    sessionToken: { options: { ...BASE_COOKIE_OPTIONS } },
    callbackUrl: { options: { ...BASE_COOKIE_OPTIONS } },
    csrfToken: { options: { ...BASE_COOKIE_OPTIONS } },
    pkceCodeVerifier: { options: { ...BASE_COOKIE_OPTIONS, maxAge: SHORT_LIVED_MAX_AGE } },
    state: { options: { ...BASE_COOKIE_OPTIONS, maxAge: SHORT_LIVED_MAX_AGE } },
    nonce: { options: { ...BASE_COOKIE_OPTIONS } },
  }
}
