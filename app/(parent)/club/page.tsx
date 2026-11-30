import { DashboardView } from "@/components/club/dashboard-view";
import { PackSyncNote } from "@/components/club/pack-sync-note";
import { loadDashboard } from "@/lib/club/data";
import { loadLeaderboard } from "@/lib/club/leaderboard-data";
import { globalBoardRows } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ClubPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const [{ notice }, data, board] = await Promise.all([searchParams, loadDashboard(), loadLeaderboard()]);
  return (
    <>
      <PackSyncNote />
      <DashboardView data={data} notice={notice} leaderboard={globalBoardRows(board.people)} />
    </>
  );
}
