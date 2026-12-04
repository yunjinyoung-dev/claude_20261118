import { Suspense } from "react";
import { CompareView } from "@/components/compare/CompareView";
import { Skeleton } from "@/components/ui/Skeleton";

export const metadata = { title: "아파트 비교 · 단지 비교" };

export default function ComparePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <CompareView />
    </Suspense>
  );
}
