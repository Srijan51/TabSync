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
      className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900"
    >
      <div className="flex items-start gap-2.5">
        <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug">
            Memory is temporarily offline — you can still place orders and record payments normally.
          </p>
          {pendingSyncCount > 0 ? (
            <p className="mt-1 text-sm text-amber-800">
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
            className="w-full border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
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
