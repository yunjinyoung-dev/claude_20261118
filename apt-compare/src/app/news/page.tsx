import { NewsSection } from "@/components/news/NewsSection";

export const metadata = { title: "아파트 비교 · 뉴스" };

export default function NewsPage() {
  return (
    <main className="pr-12">
      <NewsSection page />
    </main>
  );
}
