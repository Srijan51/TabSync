'use client';

import { useState, type FormEvent } from 'react';
import type { CustomerSummaryDto, LanguageCode } from '@/server/contracts';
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
import { CopyMagicLinkButton } from './CopyMagicLinkButton';
import { rupeesInputToPaise } from './MoneyDisplay';

export interface AddCustomerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (customer: CustomerSummaryDto) => void;
}

export function AddCustomerSheet({
  open,
  onOpenChange,
  onCreated,
}: AddCustomerSheetProps) {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [openingRupees, setOpeningRupees] = useState('0');
  const [quickNote, setQuickNote] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>('en');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdCustomer, setCreatedCustomer] =
    useState<CustomerSummaryDto | null>(null);

  const resetForm = () => {
    setName('');
    setPhone('');
    setOpeningRupees('0');
    setQuickNote('');
    setPreferredLanguage('en');
    setErrorMsg(null);
    setCreatedCustomer(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      resetForm();
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName) {
      setErrorMsg('Please enter the customer name.');
      return;
    }
    if (cleanPhone.length < 6) {
      setErrorMsg('Please enter a valid phone number.');
      return;
    }

    const openingPaise =
      openingRupees.trim() === '' ? 0 : rupeesInputToPaise(openingRupees);
    if (openingPaise === null) {
      setErrorMsg('Please enter a valid opening balance in ₹.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: true;
        customer: CustomerSummaryDto;
        magicLinkUrl: string;
        memorySyncStatus: string;
      }>('/api/owner/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          phone: cleanPhone,
          openingBalancePaise: openingPaise,
          quickNote: quickNote.trim() || undefined,
          preferredLanguage,
        }),
      });

      setCreatedCustomer(res.customer);
      onCreated(res.customer);
      showToast({
        title: `${res.customer.name} added to khata`,
        description:
          res.memorySyncStatus === 'pending'
            ? 'Saved in ledger; note queued for memory sync.'
            : 'Ready to share their private Magic Link.',
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
          : 'Could not save customer. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent>
        {createdCustomer ? (
          <div className="space-y-4">
            <SheetHeader>
              <SheetTitle>Regular Added!</SheetTitle>
              <SheetDescription>
                Share this private Magic Link with{' '}
                <strong className="text-stone-900">{createdCustomer.name}</strong>{' '}
                on WhatsApp so they can reorder without logging in.
              </SheetDescription>
            </SheetHeader>

            <div className="rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Permanent Magic Link
              </p>
              <p className="mt-1 break-all font-mono text-sm text-stone-800">
                {createdCustomer.magicLinkUrl}
              </p>
            </div>

            <CopyMagicLinkButton
              url={createdCustomer.magicLinkUrl}
              label="Copy WhatsApp Magic Link"
              variant="default"
              className="w-full"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              className="w-full"
            >
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <SheetHeader>
              <SheetTitle>Add Regular from Diary</SheetTitle>
              <SheetDescription>
                Carry over their paper khata balance in 10 seconds.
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
                Customer Name <span className="text-red-700">*</span>
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Subhashis Sen"
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-stone-700">
                Phone Number <span className="text-red-700">*</span>
              </label>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g., 9800000001"
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-stone-700">
                Opening Balance from Paper Diary (₹)
              </label>
              <Input
                type="number"
                step="0.01"
                value={openingRupees}
                onChange={(e) => setOpeningRupees(e.target.value)}
                placeholder="0"
                disabled={isSubmitting}
              />
              <p className="text-xs text-stone-500">
                Enter positive ₹ for pending due, or negative ₹ if they have advance credit.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-stone-700">
                Preferred Language
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'en', label: 'English' },
                    { value: 'bn', label: 'বাংলা' },
                    { value: 'banglish', label: 'Banglish' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setPreferredLanguage(opt.value)}
                    className={`min-h-[48px] rounded-lg border px-2 text-sm font-semibold transition-colors ${
                      preferredLanguage === opt.value
                        ? 'border-blue-900 bg-blue-900 text-white'
                        : 'border-[#E5E0D8] bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-stone-700">
                Quick Note (What they usually take)
              </label>
              <textarea
                rows={3}
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                disabled={isSubmitting}
                placeholder="e.g., Usually takes 5kg Miniket rice, 1L mustard oil, pays on the 5th"
                className="w-full rounded-lg border border-[#E5E0D8] bg-white px-3.5 py-2.5 text-base text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
              />
            </div>

            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? 'Saving to Khata…' : 'Save & Generate Magic Link'}
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
