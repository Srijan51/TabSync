'use client';

import { useState, type FormEvent } from 'react';
import { apiRequest, ApiClientError } from '../api-client';
import { useToast } from './ToastProvider';
import { Button } from '../ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';

export interface CorrectMemorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  onCorrected: (memoryLearningUntil: string | null) => void;
}

export function CorrectMemorySheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  onCorrected,
}: CorrectMemorySheetProps) {
  const { showToast } = useToast();
  const [correctionText, setCorrectionText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCorrectionText('');
      setErrorMsg(null);
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleanText = correctionText.trim();
    if (!cleanText) {
      setErrorMsg('Please enter what should be corrected or remembered.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: true;
        memorySyncStatus: string;
        memoryLearningUntil: string | null;
        requestId: string;
      }>(`/api/owner/memory/${customerId}/correct`, {
        method: 'POST',
        body: JSON.stringify({ correctionText: cleanText }),
      });

      showToast({
        title: `Memory updated for ${customerName}`,
        description:
          res.memorySyncStatus === 'pending'
            ? 'Queued to sync when Geniffy is back online.'
            : 'TabSync is learning this correction now.',
        requestId: res.requestId,
        variant: 'success',
      });

      onCorrected(res.memoryLearningUntil);
      handleOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
          : 'Could not save memory correction. Please try again.';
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
            <SheetTitle>Correct Memory</SheetTitle>
            <SheetDescription>
              Update what TabSync remembers for{' '}
              <strong className="text-stone-900">{customerName}</strong> so future order drafts stay accurate.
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
              Correction or Updated Habit <span className="text-red-700">*</span>
            </label>
            <textarea
              rows={4}
              value={correctionText}
              onChange={(e) => setCorrectionText(e.target.value)}
              disabled={isSubmitting}
              placeholder="e.g., Switched from 5kg Miniket rice to 2kg Aashirvaad atta; usually pays on the 10th now."
              className="w-full rounded-lg border border-[#E5E0D8] bg-[#FAF8F5] p-3.5 text-base leading-relaxed text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
              required
            />
          </div>

          <Button
            type="submit"
            disabled={isSubmitting || !correctionText.trim()}
            className="w-full"
          >
            {isSubmitting ? 'Saving Correction…' : 'Save Memory Correction'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
