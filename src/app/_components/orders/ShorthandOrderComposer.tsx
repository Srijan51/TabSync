'use client';

import { useState, type FormEvent } from 'react';
import { SendHorizontal, Sparkles } from 'lucide-react';
import type { DraftOrderResponse, OrderSource } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { SafeErrorCard } from '../global/SafeErrorCard';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { InlineDraftReceiptCard } from './InlineDraftReceiptCard';

export interface ShorthandOrderComposerProps {
  source: OrderSource;
  customerId?: string;
  magicToken?: string;
  exampleChips?: ReadonlyArray<string>;
  onOrderConfirmed: (result: {
    orderId: string;
    totalPaise: number;
    newBalancePaise: number;
    memoryLearningUntil: string | null;
  }) => void;
}

export function ShorthandOrderComposer({
  source,
  customerId,
  magicToken,
  exampleChips = [],
  onOrderConfirmed,
}: ShorthandOrderComposerProps) {
  const [rawInputText, setRawInputText] = useState('');
  const [isDrafting, setIsDrafting] = useState(false);
  const [draft, setDraft] = useState<DraftOrderResponse | null>(null);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
    isLlmUnavailable?: boolean;
  } | null>(null);

  const runDraft = async (textOverride?: string) => {
    const text = (textOverride ?? rawInputText).trim();
    if (!text || isDrafting) {
      return;
    }

    setIsDrafting(true);
    setErrorState(null);
    try {
      const res = await apiRequest<DraftOrderResponse>('/api/orders/draft', {
        method: 'POST',
        headers: {
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          ...(customerId ? { customerId } : {}),
          rawInputText: text,
          source,
        }),
      });
      setDraft(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorState({
          message:
            err.code === 'LLM_UNAVAILABLE'
              ? 'Smart drafting is unavailable right now. Please add items manually or try again.'
              : err.message,
          requestId: err.requestId,
          isLlmUnavailable: err.code === 'LLM_UNAVAILABLE',
        });
      } else {
        setErrorState({
          message: 'Could not draft order. Please check your connection and try again.',
        });
      }
    } finally {
      setIsDrafting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runDraft();
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white p-4 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="shorthand-order-input"
            className="flex items-center gap-1.5 text-base font-semibold text-stone-900"
          >
            <Sparkles className="h-4 w-4 text-blue-900" aria-hidden="true" />
            <span>Quick Order (English, বাংলা, or Banglish)</span>
          </label>
        </div>

        <textarea
          id="shorthand-order-input"
          rows={3}
          value={rawInputText}
          onChange={(e) => setRawInputText(e.target.value)}
          disabled={isDrafting}
          placeholder='e.g., "same as last week, plus 2 kg atta" or "আগের মতোই, আর ২ কেজি আটা"'
          className="w-full rounded-lg border border-[#E5E0D8] bg-[#FAF8F5] p-3.5 text-base leading-relaxed text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 disabled:opacity-60"
        />

        {exampleChips.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {exampleChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={isDrafting}
                onClick={() => setRawInputText(chip)}
                className="min-h-[40px] rounded-full border border-[#E5E0D8] bg-stone-50 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        ) : null}

        <Button
          type="submit"
          disabled={isDrafting || !rawInputText.trim()}
          className="w-full"
        >
          <SendHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>{isDrafting ? 'Checking usual items & prices…' : 'Draft Order'}</span>
        </Button>
      </form>

      {isDrafting ? (
        <div className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white p-4">
          <p className="text-sm font-semibold text-blue-900">
            Checking usual items &amp; prices…
          </p>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : null}

      {!isDrafting && errorState ? (
        <SafeErrorCard
          message={errorState.message}
          requestId={errorState.requestId}
          onRetry={() => void runDraft()}
        />
      ) : null}

      {!isDrafting && draft ? (
        <InlineDraftReceiptCard
          key={draft.draftOrderId}
          draft={draft}
          magicToken={magicToken}
          onDiscard={() => setDraft(null)}
          onConfirmed={(result) => {
            setDraft(null);
            setRawInputText('');
            onOrderConfirmed(result);
          }}
        />
      ) : null}
    </div>
  );
}
