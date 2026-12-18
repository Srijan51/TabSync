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
import GlideSelect from '../ui/GlideSelect';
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
              <strong className="text-black">{customerName}</strong>.
            </SheetDescription>
          </SheetHeader>

          <div className="flex items-center justify-between rounded-[16px] border border-black bg-[#fff6d2] px-4 py-3">
            <span className="text-sm font-medium text-black">Current Balance</span>
            <MoneyDisplay paise={currentBalancePaise} size="md" />
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-[16px] border-[1.5px] border-black bg-[#fff6d2] p-3.5 text-sm font-medium text-black"
            >
              {errorMsg}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-black">
              Amount Received (₹) <span aria-hidden="true">*</span>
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
            <label className="block text-sm font-bold text-black">
              Payment Method
            </label>
            <GlideSelect
              options={[
                { value: 'cash', label: 'Cash', tag: 'Counter' },
                { value: 'upi', label: 'UPI', tag: 'Digital' },
              ]}
              value={method}
              onChange={(val) => setMethod(val as PaymentMethod)}
              ariaLabel="Payment Method"
              showTags
              accentColor="#ffd801"
              surfaceColor="#ffffff"
              highlightColor="#fff6d2"
              textColor="#000000"
              size="md"
              radius={9999}
              placement="bottom"
              align="left"
              popDuration={180}
              glideDuration={220}
              rememberPosition
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-black">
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
            <div className="flex items-center justify-between rounded-[16px] border border-[#cccbc7] bg-[#fff6d2]/60 px-4 py-3">
              <span className="text-sm font-medium text-black">After Payment</span>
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
