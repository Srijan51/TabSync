'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { LanguageCode, ReminderResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { SafeErrorCard } from '../global/SafeErrorCard';
import { useToast } from '../global/ToastProvider';
import { Button } from '../ui/button';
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
              Drafted for <strong className="text-stone-900">{customerName}</strong>. Edit if needed and copy for WhatsApp.
            </SheetDescription>
          </SheetHeader>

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
                disabled={isLoading}
                onClick={() => handleSelectLanguage(opt.value)}
                className={`min-h-[48px] rounded-lg border px-2 text-sm font-semibold transition-colors ${
                  language === opt.value
                    ? 'border-blue-900 bg-blue-900 text-white'
                    : 'border-[#E5E0D8] bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : errorState ? (
            <SafeErrorCard
              message={errorState.message}
              requestId={errorState.requestId}
              onRetry={() => void fetchReminder(language)}
            />
          ) : (
            <>
              <textarea
                rows={4}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full rounded-lg border border-[#E5E0D8] bg-[#FAF8F5] p-3.5 text-base leading-relaxed text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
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
