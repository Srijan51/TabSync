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
                <strong className="font-semibold text-[#0f172b]">{createdCustomer.name}</strong>{' '}
                on WhatsApp so they can reorder without logging in.
              </SheetDescription>
            </SheetHeader>

            <div className="rounded-[12px] border border-[#e2e8f0] bg-[#f1f5f9] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#62748e]">
                Permanent Magic Link
              </p>
              <p className="mt-1 break-all text-sm font-medium text-[#0f172b]">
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
                className="border-l-2 border-[#991b1b] pl-3 py-0.5 text-sm font-medium text-[#991b1b]"
              >
                {errorMsg}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#0f172b]">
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
              <label className="block text-sm font-medium text-[#0f172b]">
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
              <label className="block text-sm font-medium text-[#0f172b]">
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
              <p className="text-xs text-[#62748e]">
                Enter positive ₹ for pending due, or negative ₹ if they have advance credit.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#0f172b]">
                Preferred Language
              </label>
              <GlideSelect
                options={[
                  { value: 'en', label: 'English', tag: 'EN' },
                  { value: 'bn', label: 'বাংলা', tag: 'BN' },
                  { value: 'banglish', label: 'Banglish', tag: 'Latn' },
                ]}
                value={preferredLanguage}
                onChange={(val) => setPreferredLanguage(val as LanguageCode)}
                ariaLabel="Preferred Language"
                showTags
                accentColor="#0c2764"
                surfaceColor="#ffffff"
                highlightColor="#f1f5f9"
                textColor="#0f172b"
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
              <label className="block text-sm font-medium text-[#0f172b]">
                Quick Note (What they usually take)
              </label>
              <textarea
                rows={3}
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                disabled={isSubmitting}
                placeholder="e.g., Usually takes 5kg Miniket rice, 1L mustard oil, pays on the 5th"
                className="w-full rounded-[12px] border border-[#e2e8f0] bg-white px-4 py-3 text-base text-[#0f172b] placeholder:text-[#62748e] focus-visible:border-[#0c2764] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0c2764]"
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
