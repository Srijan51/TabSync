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
      // Ignore clipboard failures
    }
  };

  return (
    <div
      role="alert"
      className="rounded-[20px] border-[1.5px] border-black bg-white p-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-[#ffd801]">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold text-black">{message}</p>
          {requestId ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#cccbc7] bg-[#fff6d2] px-3 py-1 font-mono text-xs text-black">
                Ref: {requestId}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-black px-3 text-xs font-bold text-black hover:bg-[#fff6d2]"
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
        <div className="mt-5">
          <Button
            type="button"
            variant="default"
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
