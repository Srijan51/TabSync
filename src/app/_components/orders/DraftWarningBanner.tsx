import { AlertTriangle, Info } from 'lucide-react';
import type { DraftWarningDto } from '@/server/contracts';

export function DraftWarningBanner({
  warnings,
}: {
  warnings: ReadonlyArray<DraftWarningDto>;
}) {
  if (warnings.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      {warnings.map((warning, idx) => {
        const isFirstTime = warning.code === 'NO_HISTORY_FIRST_TIME';
        return (
          <div
            key={`${warning.code}-${idx}`}
            role="status"
            className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm ${
              isFirstTime
                ? 'border-sky-200 bg-sky-50 text-sky-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {isFirstTime ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
            )}
            <p className="leading-snug font-medium">{warning.message}</p>
          </div>
        );
      })}
    </div>
  );
}
