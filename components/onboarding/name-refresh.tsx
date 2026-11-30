"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function NameRefresh() {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    void fetch("/api/club/profile-refresh", { method: "POST" })
      .then((response) => {
        if (response.ok && !stopped) router.refresh();
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [router]);
  return null;
}
