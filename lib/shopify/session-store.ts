export const SHOP_RELINK_COOKIE = "ctc_shop_relink";
export const SHOP_SESSION_ERROR_COOKIE = "ctc_shop_session_error";

const OPTIONAL_COLUMNS = ["shop_id", "profile_synced_at"] as const;

export type DbError = { code?: string; message?: string } | null;

export type SessionWriteError = { code: string; message: string };

export type SessionWrite = {
  accountId: string;
  customerGid: string;
  sub: string;
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  idToken: string;
  shopId: string | null;
  profileSyncedAt: string | null;
};

export type SessionWriteResult = {
  ok: boolean;
  error: SessionWriteError | null;
  omittedColumns: string[];
};

export type SessionStore = {
  upsert(row: Record<string, unknown>, onConflict: "account_id"): Promise<{ error: DbError }>;
  deleteOtherCustomer(customerGid: string, accountId: string): Promise<{ error: DbError }>;
  selectByAccount(accountId: string): Promise<{ data: Record<string, unknown> | null; error: DbError }>;
};

export function isMissingColumn(error: DbError, column?: string) {
  if (!error) return false;
  if (error.code !== "42703" && error.code !== "PGRST204") return false;
  if (!column) return true;
  return (error.message ?? "").includes(column);
}

export function publicDbError(error: DbError): SessionWriteError {
  const code = (error?.code || "db").replace(/[^A-Za-z0-9_]/g, "").slice(0, 40) || "db";
  const message = (error?.message || "Session write failed.")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted]")
    .replace(/shpat_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/shpss_[A-Za-z0-9]+/g, "[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/gid:\/\/shopify\/\S+/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return { code, message: message || "Session write failed." };
}

export function parseSessionWriteError(raw: string | undefined | null): SessionWriteError | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { code?: unknown; message?: unknown };
    if (typeof parsed.code !== "string" || typeof parsed.message !== "string") return null;
    return publicDbError({ code: parsed.code, message: parsed.message });
  } catch {
    return null;
  }
}

function missingColumnName(error: DbError) {
  if (!isMissingColumn(error)) return null;
  const message = error?.message ?? "";
  for (const column of OPTIONAL_COLUMNS) {
    if (message.includes(column)) return column;
  }
  return "*";
}

export async function persistShopSession(store: SessionStore, input: SessionWrite): Promise<SessionWriteResult> {
  const pending: Record<string, unknown> = {
    account_id: input.accountId,
    customer_gid: input.customerGid,
    shopify_sub: input.sub,
    access_token: input.accessToken,
    access_expires_at: input.accessExpiresAt,
    refresh_token: input.refreshToken,
    id_token: input.idToken,
    updated_at: new Date().toISOString(),
  };
  if (input.shopId) pending.shop_id = input.shopId;
  if (input.profileSyncedAt) pending.profile_synced_at = input.profileSyncedAt;

  const omitted: string[] = [];
  let written = false;
  let moved = false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const saved = await store.upsert(pending, "account_id");
    if (!saved.error) {
      written = true;
      break;
    }
    const missing = missingColumnName(saved.error);
    if (missing && missing !== "*" && missing in pending) {
      delete pending[missing];
      omitted.push(missing);
      continue;
    }
    if (missing === "*") {
      let stripped = false;
      for (const column of OPTIONAL_COLUMNS) {
        if (column in pending) {
          delete pending[column];
          omitted.push(column);
          stripped = true;
        }
      }
      if (stripped) continue;
    }
    if (saved.error.code === "23505" && !moved) {
      const deleted = await store.deleteOtherCustomer(input.customerGid, input.accountId);
      if (deleted.error) return { ok: false, error: publicDbError(deleted.error), omittedColumns: omitted };
      moved = true;
      continue;
    }
    return { ok: false, error: publicDbError(saved.error), omittedColumns: omitted };
  }
  if (!written) return { ok: false, error: { code: "db", message: "Session write failed." }, omittedColumns: omitted };

  const check = await store.selectByAccount(input.accountId);
  if (check.error) return { ok: false, error: publicDbError(check.error), omittedColumns: omitted };
  if (!check.data || check.data.account_id !== input.accountId) {
    return { ok: false, error: { code: "not_found", message: "Session row was not visible after write." }, omittedColumns: omitted };
  }
  return { ok: true, error: null, omittedColumns: omitted };
}

export async function readDebugSession(store: SessionStore, userId: string, writeError: SessionWriteError | null) {
  const selected = await store.selectByAccount(userId);
  const row = selected.data;
  const visible = Boolean(row && row.account_id === userId && !selected.error);
  return {
    sessionRowExists: visible,
    sessionWriteError: visible ? null : writeError ?? (selected.error ? publicDbError(selected.error) : null),
    row: visible ? row : null,
  };
}

export function relinkAction(input: { needsRelink: boolean; alreadyAttempted: boolean }) {
  if (!input.needsRelink || input.alreadyAttempted) return "stay" as const;
  return "signin" as const;
}

export function safeReturnTo(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return "/club";
  if (value === "/my-packs" || value.startsWith("/my-packs?")) return "/club";
  return value;
}

export function relinkHref(returnTo: string) {
  return `/auth/shopify/relink?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
}
