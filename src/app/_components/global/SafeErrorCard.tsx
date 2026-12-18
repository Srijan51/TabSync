'use client';

import { useState } from 'react';
import { AlertCircle, Check, Copy, RotateCcw } from 'lucide-react';
import { Button } from '../ui/button';

export interface SafeErrorCardProps {
  message: string;
  requestId?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
}

export function SafeErrorCard({
  message,
  requestId,
  onRetry,
  retryLabel = 'Try Again',
}: SafeErrorCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!requestId || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(requestId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-stone-900">{message}</p>
          {requestId ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-stone-100 px-2 py-1 font-mono text-xs text-stone-700">
                Request ID: {requestId}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 text-xs font-semibold text-blue-900 hover:bg-blue-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy ID</span>
                  </>
                )}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {onRetry ? (
        <div className="mt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="w-full"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{retryLabel}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
