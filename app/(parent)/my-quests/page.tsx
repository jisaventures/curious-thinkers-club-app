import { MyPacksPage } from "@/components/club/my-packs-page";
import { PackSyncNote } from "@/components/club/pack-sync-note";
import { loadDashboard } from "@/lib/club/data";

export default async function Page() {
  const data = await loadDashboard();
  return (
    <>
      <PackSyncNote />
      <MyPacksPage packs={data.home.ownedPacks} />
    </>
  );
}
