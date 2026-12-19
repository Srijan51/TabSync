'use client';

import { RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '../ui/button';

export interface MemoryOfflineBannerProps {
  memoryOnline: boolean;
  pendingSyncCount?: number;
  isRetrying?: boolean;
  onRetrySync?: () => void;
  memoryOfflineFallback?: boolean;
}

export function MemoryOfflineBanner({
  memoryOnline,
  pendingSyncCount = 0,
  isRetrying = false,
  onRetrySync,
  memoryOfflineFallback = false,
}: MemoryOfflineBannerProps) {
  if (memoryOnline && !memoryOfflineFallback) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-[12px] border border-[#e2e8f0] bg-[#f1f5f9] p-4 text-[#0f172b]"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-[#e2e8f0] bg-white text-[#45556c]">
          <WifiOff className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-[#0f172b]">
            Memory is temporarily offline — you can still place orders and record payments normally.
          </p>
          {pendingSyncCount > 0 ? (
            <p className="mt-1 text-sm text-[#62748e]">
              {pendingSyncCount} {pendingSyncCount === 1 ? 'update' : 'updates'} queued to sync automatically.
            </p>
          ) : null}
        </div>
      </div>

      {onRetrySync && pendingSyncCount > 0 ? (
        <div className="mt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRetrying}
            onClick={onRetrySync}
            className="w-full sm:w-auto"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRetrying ? 'Syncing…' : 'Retry Sync'}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
