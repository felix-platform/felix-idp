import { Skeleton } from "@astryxdesign/core/Skeleton";

export function LoadingRows({ count = 4 }: { count?: number }) {
  return <div aria-busy="true">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="flex items-center gap-4 px-4 py-4">
        <Skeleton width={32} height={32} radius={2} index={index} />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton width="38%" height={14} index={index} />
          <Skeleton width="68%" height={10} index={index} />
        </div>
        <Skeleton width={64} height={24} radius={2} index={index} />
      </div>
    ))}
  </div>;
}

export function LoadingPage() {
  return <div aria-busy="true" className="mx-auto w-full max-w-5xl space-y-6 px-6 py-10">
    <Skeleton width="30%" height={32} />
    <Skeleton width="55%" height={16} />
    <LoadingRows />
  </div>;
}

export function LoadingForm() {
  return <div aria-busy="true" className="w-full space-y-4">
    <Skeleton width="35%" height={14} />
    <Skeleton width="100%" height={40} radius={2} />
    <Skeleton width="100%" height={40} radius={2} index={1} />
  </div>;
}
