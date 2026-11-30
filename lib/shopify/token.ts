const REFRESH_WINDOW_MS = 60_000;

export function tokenNeedsRefresh(expiresAtMs: number, now: number) {
  return !Number.isFinite(expiresAtMs) || expiresAtMs - now <= REFRESH_WINDOW_MS;
}

/** Shop sign-in is only required when the refresh token itself is rejected. */
export function shopSignInRequired(code: string) {
  return code === "invalid_token" || code === "invalid_grant" || code.startsWith("http_4");
}
