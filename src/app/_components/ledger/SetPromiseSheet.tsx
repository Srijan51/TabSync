'use client';

import { useState, type FormEvent } from 'react';
import { apiRequest, ApiClientError } from '../api-client';
import { useToast } from '../global/ToastProvider';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import {
  formatPaiseToRupees,
  paiseToInputRupees,
  rupeesInputToPaise,
} from './MoneyDisplay';

function getTomorrowIsoDate(): string {
  const tomorrow = new Date(Date.now() + 86_400_000);
  return tomorrow.toISOString().slice(0, 10);
}

export interface SetPromiseSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  currentBalancePaise: number;
  onSaved: (memoryLearningUntil: string | null) => void;
}

export function SetPromiseSheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  currentBalancePaise,
  onSaved,
}: SetPromiseSheetProps) {
  const { showToast } = useToast();
  const [amountRupees, setAmountRupees] = useState(
    currentBalancePaise > 0 ? paiseToInputRupees(currentBalancePaise) : '',
  );
  const [promisedDate, setPromisedDate] = useState(getTomorrowIsoDate);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setAmountRupees(
        currentBalancePaise > 0 ? paiseToInputRupees(currentBalancePaise) : '',
      );
      setPromisedDate(getTomorrowIsoDate());
      setNote('');
      setErrorMsg(null);
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    const amountPaise = rupeesInputToPaise(amountRupees);
    if (amountPaise === null || amountPaise <= 0) {
      setErrorMsg('Promised amount must be greater than ₹0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(promisedDate)) {
      setErrorMsg('Please pick a valid promised date.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: true;
        memoryLearningUntil: string | null;
      }>(`/api/owner/customers/${customerId}/promises`, {
        method: 'POST',
        body: JSON.stringify({
          promisedAmountPaise: amountPaise,
          promisedDate,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });

      showToast({
        title: 'Payment promise saved',
        description: `${customerName} promised ${formatPaiseToRupees(amountPaise)} on ${promisedDate}.`,
        variant: 'success',
      });
      onSaved(res.memoryLearningUntil);
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
          : 'Could not save promise. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <SheetHeader>
            <SheetTitle>Set Payment Promise</SheetTitle>
            <SheetDescription>
              Note when <strong className="text-stone-900">{customerName}</strong>{' '}
              promised to pay so it appears on Today&apos;s checklist.
            </SheetDescription>
          </SheetHeader>

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800"
            >
              {errorMsg}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-stone-700">
              Promised Amount (₹) <span className="text-red-700">*</span>
            </label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="e.g., 500"
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-stone-700">
              Promised Date <span className="text-red-700">*</span>
            </label>
            <Input
              type="date"
              value={promisedDate}
              onChange={(e) => setPromisedDate(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-stone-700">
              Note (optional)
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Will send via UPI on Saturday"
              disabled={isSubmitting}
            />
          </div>

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? 'Saving Promise…' : 'Save Promise'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
