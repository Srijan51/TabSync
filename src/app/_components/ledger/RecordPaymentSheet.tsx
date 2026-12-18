'use client';

import { useState, type FormEvent } from 'react';
import type { PaymentMethod } from '@/server/contracts';
import {
  apiRequest,
  ApiClientError,
  createIdempotencyKey,
} from '../api-client';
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
  MoneyDisplay,
  paiseToInputRupees,
  rupeesInputToPaise,
} from './MoneyDisplay';

export interface RecordPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  currentBalancePaise: number;
  orderId?: string;
  onRecorded: (result: {
    newBalancePaise: number;
    memoryLearningUntil: string | null;
  }) => void;
}

export function RecordPaymentSheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  currentBalancePaise,
  orderId,
  onRecorded,
}: RecordPaymentSheetProps) {
  const { showToast } = useToast();
  const [amountRupees, setAmountRupees] = useState(
    currentBalancePaise > 0 ? paiseToInputRupees(currentBalancePaise) : '',
  );
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(createIdempotencyKey);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setAmountRupees(
        currentBalancePaise > 0 ? paiseToInputRupees(currentBalancePaise) : '',
      );
      setMethod('cash');
      setNote('');
      setErrorMsg(null);
      setIdempotencyKey(createIdempotencyKey());
    }
    onOpenChange(next);
  };

  const parsedPaise = rupeesInputToPaise(amountRupees);
  const projectedBalance =
    parsedPaise !== null && parsedPaise > 0
      ? currentBalancePaise - parsedPaise
      : currentBalancePaise;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    if (parsedPaise === null || parsedPaise <= 0) {
      setErrorMsg('Payment amount must be greater than ₹0.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await apiRequest<{
        ok: true;
        newBalancePaise: number;
        memoryLearningUntil: string | null;
      }>(`/api/owner/customers/${customerId}/payments`, {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          amountPaise: parsedPaise,
          method,
          ...(orderId ? { orderId } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });

      showToast({
        title: `Recorded ${formatPaiseToRupees(parsedPaise)} (${method.toUpperCase()})`,
        description:
          res.newBalancePaise < 0
            ? `Advance credit held: ${formatPaiseToRupees(res.newBalancePaise)}`
            : `Updated balance: ${formatPaiseToRupees(res.newBalancePaise)}`,
        variant: 'success',
      });

      onRecorded({
        newBalancePaise: res.newBalancePaise,
        memoryLearningUntil: res.memoryLearningUntil,
      });
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
          : 'Could not record payment. Please try again.';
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
            <SheetTitle>Record Payment</SheetTitle>
            <SheetDescription>
              Log cash or UPI collected from{' '}
              <strong className="text-stone-900">{customerName}</strong>.
            </SheetDescription>
          </SheetHeader>

          <div className="flex items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3.5 py-2.5">
            <span className="text-sm font-medium text-stone-600">Current Balance</span>
            <MoneyDisplay paise={currentBalancePaise} size="md" />
          </div>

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
              Amount Received (₹) <span className="text-red-700">*</span>
            </label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={amountRupees}
              onChange={(e) => {
                setAmountRupees(e.target.value);
                setIdempotencyKey(createIdempotencyKey());
              }}
              placeholder="e.g., 250"
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-stone-700">
              Payment Method
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['cash', 'upi'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setMethod(opt)}
                  className={`min-h-[48px] rounded-lg border text-base font-semibold uppercase transition-colors ${
                    method === opt
                      ? 'border-blue-900 bg-blue-900 text-white'
                      : 'border-[#E5E0D8] bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-stone-700">
              Note (optional)
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Paid at counter"
              disabled={isSubmitting}
            />
          </div>

          {parsedPaise !== null && parsedPaise > 0 ? (
            <div className="flex items-center justify-between rounded-xl border border-[#E5E0D8] bg-stone-50 px-3.5 py-2.5">
              <span className="text-sm font-medium text-stone-600">
                After Payment
              </span>
              <MoneyDisplay paise={projectedBalance} size="md" />
            </div>
          ) : null}

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? 'Recording Payment…' : 'Save Payment'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
