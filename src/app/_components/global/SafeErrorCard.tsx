'use client';

import { useState } from 'react';
import { AlertCircle, Check, Copy, RotateCcw } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Button } from '../ui/button';

export interface SafeErrorCardProps {
  title?: string;
  message: string;
  requestId?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
}

export function SafeErrorCard({
  title = 'Something went wrong',
  message,
  requestId,
  onRetry,
  retryLabel = 'Try Again',
}: SafeErrorCardProps) {
  const errorKey = `${title}::${message}::${requestId ?? ''}`;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isOpen = dismissedKey !== errorKey;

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
    <>
      <AlertDialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDismissedKey(errorKey);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="mb-1 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-[#ffd801]">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <AlertDialogTitle>{title}</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-black">
              {message}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {requestId ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-[#666664]">
                Ref: {requestId}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-black px-3 text-xs font-bold text-black hover:bg-[#fff6d2]"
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

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDismissedKey(errorKey)}
              className="w-full sm:w-auto"
            >
              Close
            </Button>
            {onRetry ? (
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  setDismissedKey(null);
                  onRetry();
                }}
                className="w-full sm:w-auto"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{retryLabel}</span>
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Lightweight inline fallback on the page if the user closes the popup */}
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-[#666664]"
      >
        <span>{message}</span>
        {onRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDismissedKey(null);
              onRetry();
            }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{retryLabel}</span>
          </Button>
        ) : null}
      </div>
    </>
  );
}
