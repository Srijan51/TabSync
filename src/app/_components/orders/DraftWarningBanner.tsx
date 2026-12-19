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
            className="flex items-start gap-2 border-l-2 border-[#0c2764] pl-3 py-1 text-sm text-[#314158]"
          >
            {isFirstTime ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0c2764]" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#854d0e]"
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
