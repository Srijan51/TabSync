'use client';

import { RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '../ui/button';

export interface MemoryOfflineBannerProps {
  memoryOnline: boolean;
  memoryOfflineFallback?: boolean;
  pendingSyncCount?: number;
  isRetrying?: boolean;
  onRetrySync?: () => void;
}

export function MemoryOfflineBanner({
  memoryOnline,
  memoryOfflineFallback = false,
  pendingSyncCount = 0,
  isRetrying = false,
  onRetrySync,
}: MemoryOfflineBannerProps) {
  if (memoryOnline && !memoryOfflineFallback) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-[20px] border-[1.5px] border-black bg-white p-4 text-black"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black bg-[#fff6d2]">
          <WifiOff className="h-4 w-4 text-black" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug">
            Memory is temporarily offline — you can still place orders and record payments normally.
          </p>
          {pendingSyncCount > 0 ? (
            <p className="mt-1 text-sm text-[#666664]">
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
