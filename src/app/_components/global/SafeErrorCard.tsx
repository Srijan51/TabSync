'use client';

import { useState } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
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
  onRetry,
  retryLabel = 'Try Again',
}: SafeErrorCardProps) {
  const errorKey = `${title}::${message}`;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const isOpen = dismissedKey !== errorKey;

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
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#fef2f2] text-[#991b1b]">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <AlertDialogTitle>{title}</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-[#314158]">
              {message}
            </AlertDialogDescription>
          </AlertDialogHeader>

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
        className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-[#62748e]"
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
