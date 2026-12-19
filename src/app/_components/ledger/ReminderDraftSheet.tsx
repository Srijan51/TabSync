'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import type { LanguageCode, ReminderResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { useToast } from '../global/ToastProvider';
import { Button } from '../ui/button';
import GlideSelect from '../ui/GlideSelect';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { Skeleton } from '../ui/skeleton';

export interface ReminderDraftSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  defaultLanguage: LanguageCode;
}

export function ReminderDraftSheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  defaultLanguage,
}: ReminderDraftSheetProps) {
  const { showToast } = useToast();
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [reminderText, setReminderText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const fetchReminder = useCallback(
    async (targetLang: LanguageCode) => {
      setIsLoading(true);
      setErrorState(null);
      try {
        const res = await apiRequest<ReminderResponse>(
          `/api/owner/customers/${customerId}/reminder`,
          {
            method: 'POST',
            body: JSON.stringify({ language: targetLang }),
          },
        );
        setReminderText(res.reminderText);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorState({ message: err.message, requestId: err.requestId });
        } else {
          setErrorState({ message: 'Could not draft reminder. Please try again.' });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [customerId],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    const run = async () => {
      setIsLoading(true);
      setErrorState(null);
      try {
        const res = await apiRequest<ReminderResponse>(
          `/api/owner/customers/${customerId}/reminder`,
          {
            method: 'POST',
            body: JSON.stringify({ language: defaultLanguage }),
          },
        );
        if (active) {
          setReminderText(res.reminderText);
        }
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiClientError) {
          setErrorState({ message: err.message, requestId: err.requestId });
        } else {
          setErrorState({ message: 'Could not draft reminder. Please try again.' });
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [open, customerId, defaultLanguage]);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setLanguage(defaultLanguage);
      setCopied(false);
    }
    onOpenChange(next);
  };

  const handleSelectLanguage = (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    void fetchReminder(nextLang);
  };

  const handleCopy = async () => {
    if (!reminderText.trim()) {
      return;
    }
    try {
      await navigator.clipboard.writeText(reminderText);
      setCopied(true);
      showToast({
        title: 'Reminder copied',
        description: `Ready to send to ${customerName} on WhatsApp.`,
        variant: 'success',
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({
        title: 'Copy manually from text box',
        variant: 'default',
      });
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent>
        <div className="space-y-4">
          <SheetHeader>
            <SheetTitle>Polite Payment Reminder</SheetTitle>
            <SheetDescription>
              Drafted for <strong className="font-semibold text-[#0f172b]">{customerName}</strong>. Edit if needed and copy for WhatsApp.
            </SheetDescription>
          </SheetHeader>

          <GlideSelect
            options={[
              { value: 'en', label: 'English', tag: 'EN' },
              { value: 'bn', label: 'বাংলা', tag: 'BN' },
              { value: 'banglish', label: 'Banglish', tag: 'Latn' },
            ]}
            value={language}
            onChange={(val) => handleSelectLanguage(val as LanguageCode)}
            ariaLabel="Reminder Language"
            showTags
            accentColor="#0c2764"
            surfaceColor="#ffffff"
            highlightColor="#f1f5f9"
            textColor="#0f172b"
            size="md"
            radius={12}
            placement="bottom"
            align="left"
            popDuration={180}
            glideDuration={220}
            rememberPosition
            disabled={isLoading}
          />

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : errorState ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-[#991b1b] pl-3 py-1 text-sm text-[#991b1b]"
            >
              <p className="font-medium leading-snug">{errorState.message}</p>
              <button
                type="button"
                onClick={() => void fetchReminder(language)}
                className="inline-flex items-center gap-1 rounded-[12px] border border-[#e2e8f0] bg-white px-3 py-1 text-xs font-semibold text-[#0f172b] hover:bg-[#f1f5f9]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : (
            <>
              <textarea
                rows={4}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full rounded-[12px] border border-[#e2e8f0] bg-white p-3.5 text-base leading-relaxed text-[#0f172b] focus-visible:border-[#0c2764] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0c2764]"
              />
              <Button
                type="button"
                onClick={handleCopy}
                disabled={!reminderText.trim()}
                className="w-full"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy Reminder</span>
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
