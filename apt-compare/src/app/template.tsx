/** 화면을 옮길 때마다 살짝 페이드인 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
