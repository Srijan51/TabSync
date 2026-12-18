import { AlertTriangle } from 'lucide-react';

export function TestDataBadge() {
  return (
    <div className="sticky top-0 z-40 flex min-h-[32px] w-full items-center justify-center border-b border-amber-200 bg-amber-50 px-3 py-1 text-amber-900">
      <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide sm:text-sm">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
        <span>Test data only · No real personal or financial data</span>
      </div>
    </div>
  );
}
