type ClaimsResult = {
  data: { claims?: { sub?: string; email?: string } } | null;
  error: { message?: string } | null;
};

type AuthClient = {
  auth: {
    getClaims?: () => Promise<ClaimsResult>;
    getUser: () => Promise<{ data: { user: { id: string; email?: string | null } | null } }>;
  };
};

/** Local JWT check when supabase-js supports getClaims. Falls back to getUser only if getClaims is missing. */
export async function currentAuthUser(supabase: AuthClient) {
  if (typeof supabase.auth.getClaims === "function") {
    const result = await supabase.auth.getClaims();
    const sub = result.data?.claims?.sub;
    if (!sub) return null;
    return { id: sub, email: result.data?.claims?.email ?? null };
  }
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}
