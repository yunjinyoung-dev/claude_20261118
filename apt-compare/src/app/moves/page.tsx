import { Suspense } from "react";
import { MovesView } from "@/components/moves/MovesView";
import { Skeleton } from "@/components/ui/Skeleton";

export const metadata = { title: "아파트 비교 · 실거래 등락" };

export default function MovesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <MovesView />
    </Suspense>
  );
}
