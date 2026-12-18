import { AlertTriangle } from 'lucide-react';

export function TestDataBadge() {
  return (
    <div className="sticky top-0 z-40 flex min-h-[32px] w-full items-center justify-center border-b border-black bg-[#ffd801] px-3 py-1 text-black">
      <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide sm:text-sm">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-black" aria-hidden="true" />
        <span>Test data only · No real personal or financial data</span>
      </div>
    </div>
  );
}
