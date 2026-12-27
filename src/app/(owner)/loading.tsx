import { Skeleton } from '../_components/ui/skeleton';

export default function OwnerLoading() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      aria-busy="true"
      className="space-y-8"
    >
      <div className="mx-auto max-w-2xl space-y-3 text-center">
        <Skeleton className="mx-auto h-10 w-56 max-w-full" />
        <Skeleton className="mx-auto h-5 w-80 max-w-full" />
      </div>

      <Skeleton className="h-12 w-full" />

      <div className="overflow-hidden rounded-[16px] border border-[#e6e2da] bg-white">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="flex items-center gap-4 border-b border-[#e6e2da] p-5 last:border-b-0 sm:p-6"
          >
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/5 max-w-48" />
              <Skeleton className="h-3 w-3/5 max-w-72" />
            </div>
            <Skeleton className="hidden h-8 w-20 sm:block" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading page content...</span>
    </div>
  );
}
