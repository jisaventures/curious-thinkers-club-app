import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions, supabaseAnonKey, supabaseUrl } from "@/lib/env";

export type PendingAuthCookie = {
  name: string;
  value: string;
  options: {
    path?: string;
    maxAge?: number;
    expires?: Date;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: true | false | "lax" | "strict" | "none";
  };
};

export async function createClient(cookieSink?: PendingAuthCookie[]) {
  const url = supabaseUrl();
  const key = supabaseAnonKey();
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env.local.",
    );
  }

  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            const nextOptions = { ...options, ...authCookieOptions };
            cookieStore.set(name, value, nextOptions);
            cookieSink?.push({
              name,
              value,
              options: {
                path: authCookieOptions.path,
                httpOnly: authCookieOptions.httpOnly,
                secure: authCookieOptions.secure,
                sameSite: authCookieOptions.sameSite,
                ...(typeof options?.maxAge === "number" ? { maxAge: options.maxAge } : {}),
                ...(options?.expires instanceof Date ? { expires: options.expires } : {}),
              },
            });
          });
        } catch {
          // Server Components cannot set cookies. Middleware refreshes the session.
        }
      },
    },
  });
}
