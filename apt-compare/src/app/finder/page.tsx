import { Suspense } from "react";
import { FinderView } from "@/components/finder/FinderView";
import { Skeleton } from "@/components/ui/Skeleton";
import { REGIONS } from "@/server/regions";

export const metadata = { title: "아파트 비교 · 조건으로 찾기" };

export default function FinderPage() {
  const regions = REGIONS.map(({ lawdCd, sido, sigungu }) => ({ lawdCd, sido, sigungu }));
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <FinderView regions={regions} />
    </Suspense>
  );
}
