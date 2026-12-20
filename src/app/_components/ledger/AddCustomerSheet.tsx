'use client';

import { useState, type FormEvent } from 'react';
import type { CustomerSummaryDto, LanguageCode } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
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
          ? err.message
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
                <strong className="font-semibold text-[#1c1b19]">{createdCustomer.name}</strong>{' '}
                on WhatsApp so they can reorder without logging in.
              </SheetDescription>
            </SheetHeader>

            <div className="rounded-[12px] border border-[#e6e2da] bg-[#f7f5f0] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#76726b]">
                Permanent Magic Link
              </p>
              <p className="mt-1 break-all text-sm font-medium text-[#1c1b19]">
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
              <p
                role="alert"
                className="text-sm font-medium text-[#b33b2e]"
              >
                {errorMsg}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#1c1b19]">
                Customer Name <span aria-hidden="true">*</span>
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
              <label className="block text-sm font-medium text-[#1c1b19]">
                Phone Number <span aria-hidden="true">*</span>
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
              <label className="block text-sm font-medium text-[#1c1b19]">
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
              <p className="text-xs text-[#76726b]">
                Enter positive ₹ for pending due, or negative ₹ if they have advance credit.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#1c1b19]">
                Preferred Language
              </label>
              <GlideSelect
                options={[
                  { value: 'en', label: 'English', tag: 'EN' },
                  { value: 'bn', label: 'বাংলা', tag: 'BN' },
                  { value: 'banglish', label: 'Banglish', tag: 'EN+BN' },
                ]}
                value={preferredLanguage}
                onChange={(val) => setPreferredLanguage(val as LanguageCode)}
                ariaLabel="Preferred Language"
                showTags
                accentColor="#1c1b19"
                surfaceColor="#ffffff"
                highlightColor="#f7f5f0"
                textColor="#1c1b19"
                size="md"
                radius={12}
                placement="top"
                align="left"
                popDuration={180}
                glideDuration={220}
                rememberPosition
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#1c1b19]">
                Quick Note (What they usually take)
              </label>
              <textarea
                rows={3}
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                disabled={isSubmitting}
                placeholder="e.g., Usually takes 5kg Miniket rice, 1L mustard oil, pays on the 5th"
                className="w-full rounded-[12px] border border-[#e6e2da] bg-white px-4 py-3 text-base text-[#1c1b19] placeholder:text-[#76726b] focus-visible:border-[#1c1b19] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1c1b19]"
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
