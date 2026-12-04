import { Suspense } from "react";
import { ComplexDetail } from "@/components/complex/ComplexDetail";
import { Skeleton } from "@/components/ui/Skeleton";

export default async function ComplexPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <ComplexDetail id={decodeURIComponent(id)} />
    </Suspense>
  );
}
