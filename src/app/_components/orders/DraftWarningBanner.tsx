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
            className="flex items-start gap-2.5 rounded-[16px] border-[1.5px] border-black bg-[#fff6d2] p-3.5 text-sm text-black"
          >
            {isFirstTime ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-black" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-black"
                aria-hidden="true"
              />
            )}
            <p className="font-medium leading-snug">{warning.message}</p>
          </div>
        );
      })}
    </div>
  );
}
