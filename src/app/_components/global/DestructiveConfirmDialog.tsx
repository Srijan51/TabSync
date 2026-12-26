'use client';

import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Input } from '../ui/input';

export interface DestructiveConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  extraContent?: ReactNode;
  confirmDisabled?: boolean;
  isPending?: boolean;
  onConfirm: (reason?: string) => void | Promise<void>;
}

export function DestructiveConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Keep It',
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter reason…',
  extraContent,
  confirmDisabled = false,
  isPending = false,
  onConfirm,
}: DestructiveConfirmDialogProps) {
  const [reason, setReason] = useState('');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setReason('');
    }
    onOpenChange(nextOpen);
  };

  const trimmedReason = reason.trim();
  const canSubmit =
    !isPending &&
    !confirmDisabled &&
    (!requireReason || trimmedReason.length > 0);

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {extraContent}

        {requireReason ? (
          <div className="mt-4 space-y-1.5">
            <label className="block text-sm font-medium text-[#1c1b19]">
              {reasonLabel} <span aria-hidden="true">*</span>
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              disabled={isPending}
              autoFocus
            />
          </div>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={isPending}
            className="w-full whitespace-normal text-center sm:min-w-0 sm:flex-1"
          >
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={!canSubmit}
            onClick={(e) => {
              e.preventDefault();
              if (!canSubmit) {
                return;
              }
              void onConfirm(requireReason ? trimmedReason : undefined);
            }}
            className="w-full whitespace-normal text-center sm:min-w-0 sm:flex-1"
          >
            {isPending ? 'Processing…' : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
