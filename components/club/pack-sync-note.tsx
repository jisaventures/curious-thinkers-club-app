"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Status = { syncing: boolean; syncedAt: string | null; count: number };

export function PackSyncNote() {
  const router = useRouter();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let stopped = false;
    let previous = "";
    const started = Date.now();

    async function tick() {
      if (stopped) return;
      const response = await fetch("/api/club/sync-status").catch(() => null);
      if (!response?.ok || stopped) return;
      const body = (await response.json()) as Status;
      const key = `${body.syncedAt ?? ""}:${body.count}`;
      if (previous && previous !== key) {
        setVisible(false);
        router.refresh();
        return;
      }
      previous = key;
      setVisible(body.syncing);
      if (body.syncing && Date.now() - started < 20_000) {
        window.setTimeout(() => void tick(), 2000);
      }
    }

    void tick();
    return () => {
      stopped = true;
    };
  }, [router]);

  if (!visible) return null;
  return <p className="rounded-2xl bg-white px-4 py-3 text-sm font-bold text-[#306A51]">Checking the shop for your packs…</p>;
}
