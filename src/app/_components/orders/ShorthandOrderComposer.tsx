'use client';

import { useCallback, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SendHorizontal,
  ShoppingBasket,
  Sparkles,
} from 'lucide-react';
import type {
  CatalogItemDto,
  ClarificationOptionDto,
  DraftOrderResponse,
  OrderSource,
  PendingClarificationDto,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { formatPaiseToRupees, MoneyDisplay } from '../ledger/MoneyDisplay';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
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
  const [mode, setMode] = useState<'ai' | 'manual'>('ai');
  const [rawInputText, setRawInputText] = useState('');
  const [isDrafting, setIsDrafting] = useState(false);
  const [draft, setDraft] = useState<DraftOrderResponse | null>(null);
  const [pendingClarification, setPendingClarification] =
    useState<PendingClarificationDto | null>(null);
  const [isResolvingClarification, setIsResolvingClarification] =
    useState(false);
  const [clarificationHistory, setClarificationHistory] = useState<
    Array<{ questionText: string; answerLabel: string }>
  >([]);
  const rawInputRef = useRef<HTMLTextAreaElement>(null);
  const [errorState, setErrorState] = useState<{
    message: string;
    isLlmUnavailable?: boolean;
  } | null>(null);

  // Manual Price List picker state
  const [catalog, setCatalog] = useState<CatalogItemDto[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const endpoint = magicToken
        ? `/api/c/${encodeURIComponent(magicToken)}/catalog`
        : '/api/owner/catalog';
      const res = await apiRequest<{ ok: true; items: CatalogItemDto[] }>(
        endpoint,
      );
      setCatalog(res.items.filter((i) => i.isActive));
    } catch (err) {
      setCatalogError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not load shop price list.',
      );
    } finally {
      setCatalogLoading(false);
    }
  }, [magicToken]);

  const switchToManualMode = () => {
    setErrorState(null);
    setMode('manual');
    if (catalog === null && !catalogLoading) {
      void loadCatalog();
    }
  };

  const runDraft = async (textOverride?: string) => {
    const text = (textOverride ?? rawInputText).trim();
    if (!text || isDrafting) {
      return;
    }

    setIsDrafting(true);
    setErrorState(null);
    setPendingClarification(null);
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
      if (res.status === 'clarification_required' && res.clarification) {
        setPendingClarification(res.clarification);
      } else {
        setDraft(res);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorState({
          message:
            err.code === 'LLM_UNAVAILABLE'
              ? 'Smart drafting is unavailable right now. Pick items from the price list or try again.'
              : err.message,
          isLlmUnavailable: err.code === 'LLM_UNAVAILABLE',
        });
      } else {
        setErrorState({
          message:
            'Could not draft order. Please check your connection and try again.',
        });
      }
    } finally {
      setIsDrafting(false);
    }
  };

  const handleSelectClarificationOption = async (
    option: ClarificationOptionDto,
  ) => {
    if (!pendingClarification || isResolvingClarification) {
      return;
    }
    setIsResolvingClarification(true);
    setErrorState(null);
    try {
      const res = await apiRequest<DraftOrderResponse>('/api/orders/clarify', {
        method: 'POST',
        headers: {
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          ...(customerId ? { customerId } : {}),
          clarificationId: pendingClarification.clarificationId,
          selectedOptionId: option.optionId,
        }),
      });
      if (res.status === 'clarification_required' && res.clarification) {
        setPendingClarification(res.clarification);
      } else {
        setClarificationHistory((prev) => [
          ...prev.slice(-2),
          {
            questionText: pendingClarification.questionText,
            answerLabel: option.title,
          },
        ]);
        setDraft(res);
        setPendingClarification(null);
      }
    } catch (err) {
      setErrorState({
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Could not apply your choice. Please try again.',
      });
    } finally {
      setIsResolvingClarification(false);
    }
  };

  const handleSubmitFreeTextClarification = async (replyText: string) => {
    const reply = replyText.trim();
    if (!pendingClarification || !reply || isResolvingClarification) {
      return;
    }
    setIsResolvingClarification(true);
    setErrorState(null);
    try {
      const res = await apiRequest<DraftOrderResponse>('/api/orders/clarify', {
        method: 'POST',
        headers: {
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          ...(customerId ? { customerId } : {}),
          clarificationId: pendingClarification.clarificationId,
          freeTextAnswer: reply,
        }),
      });
      if (res.status === 'clarification_required' && res.clarification) {
        setPendingClarification(res.clarification);
      } else {
        setClarificationHistory((prev) => [
          ...prev.slice(-2),
          {
            questionText: pendingClarification.questionText,
            answerLabel: reply,
          },
        ]);
        setDraft(res);
        setPendingClarification(null);
      }
    } catch (err) {
      setErrorState({
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Could not match your reply. Please tap one of the options.',
      });
    } finally {
      setIsResolvingClarification(false);
    }
  };

  const handleDismissClarification = async () => {
    if (!pendingClarification || isResolvingClarification) {
      return;
    }
    const targetId = pendingClarification.clarificationId;
    setPendingClarification(null);
    setRawInputText('');
    setTimeout(() => rawInputRef.current?.focus(), 0);
    try {
      await apiRequest('/api/orders/clarify', {
        method: 'POST',
        headers: {
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          ...(customerId ? { customerId } : {}),
          clarificationId: targetId,
          dismiss: true,
        }),
      });
    } catch {
      // Non-blocking cleanup
    }
  };

  const handleReopenClarification = async () => {
    if (!draft?.clarificationId || isResolvingClarification) {
      return;
    }
    const targetId = draft.clarificationId;
    setIsResolvingClarification(true);
    try {
      const res = await apiRequest<DraftOrderResponse>('/api/orders/clarify', {
        method: 'POST',
        headers: {
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          ...(customerId ? { customerId } : {}),
          clarificationId: targetId,
          reopen: true,
        }),
      });
      if (res.status === 'clarification_required' && res.clarification) {
        setPendingClarification(res.clarification);
        setDraft(null);
      }
    } catch (err) {
      setErrorState({
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Could not reopen options. Please try again.',
      });
    } finally {
      setIsResolvingClarification(false);
    }
  };

  const handleManualDraft = async () => {
    if (!catalog || isDrafting) {
      return;
    }
    const picked = catalog
      .filter((item) => (selectedQty[item.id] ?? 0) > 0)
      .map((item) => ({
        catalogItemId: item.id,
        itemName: item.canonicalName,
        quantity: selectedQty[item.id] ?? 1,
        unit: item.defaultUnit,
        unitPricePaise: item.unitPricePaise,
      }));

    if (picked.length === 0) {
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
          source: magicToken ? 'customer_magic_link' : 'owner_manual',
          manualItems: picked,
        }),
      });
      setDraft(res);
    } catch (err) {
      setErrorState({
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Could not create manual draft. Please try again.',
      });
    } finally {
      setIsDrafting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runDraft();
  };

  const adjustManualQty = (itemId: string, delta: number) => {
    setSelectedQty((prev) => {
      const current = prev[itemId] ?? 0;
      const next = Math.max(0, Number((current + delta).toFixed(3)));
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const selectedCount = Object.keys(selectedQty).length;
  const selectedTotalPaise = (catalog ?? []).reduce((sum, item) => {
    const qty = selectedQty[item.id] ?? 0;
    return qty > 0 ? sum + Math.round(qty * item.unitPricePaise) : sum;
  }, 0);

  const query = catalogSearch.trim().toLowerCase();
  const filteredCatalog = (catalog ?? []).filter(
    (item) =>
      !query ||
      item.canonicalName.toLowerCase().includes(query) ||
      item.aliases.some((a) => a.toLowerCase().includes(query)),
  );

  return (
    <div className="space-y-4">
      <div className="space-y-4 rounded-[12px] border border-[#e6e2da] bg-white p-6 shadow-[0_10px_15px_-3px_rgba(28,27,25,0.06),0_4px_6px_-4px_rgba(28,27,25,0.05)]">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-[12px] border border-[#e6e2da] bg-[#f7f5f0] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('ai');
              setErrorState(null);
            }}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm transition-colors cursor-pointer ${
              mode === 'ai'
                ? 'bg-white font-semibold text-[#1c1b19] shadow-xs'
                : 'font-medium text-[#4f4c47] hover:text-[#1c1b19]'
            }`}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Quick Text</span>
          </button>
          <button
            type="button"
            onClick={switchToManualMode}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm transition-colors cursor-pointer ${
              mode === 'manual'
                ? 'bg-white font-semibold text-[#1c1b19] shadow-xs'
                : 'font-medium text-[#4f4c47] hover:text-[#1c1b19]'
            }`}
          >
            <ShoppingBasket className="h-4 w-4" aria-hidden="true" />
            <span>
              Pick Items{selectedCount > 0 ? ` (${selectedCount})` : ''}
            </span>
          </button>
        </div>

        {mode === 'ai' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <label
              htmlFor="shorthand-order-input"
              className="block text-sm font-semibold text-[#1c1b19]"
            >
              Type Order (English, বাংলা, or Banglish)
            </label>

            <textarea
              ref={rawInputRef}
              id="shorthand-order-input"
              rows={3}
              value={rawInputText}
              onChange={(e) => {
                setRawInputText(e.target.value);
                if (errorState) {
                  setErrorState(null);
                }
              }}
              disabled={isDrafting}
              placeholder='e.g., "same as last week, plus 2 kg atta" or "আগের মতোই, আর ২ কেজি আটা"'
              className="w-full rounded-[12px] border border-[#e6e2da] bg-white p-3.5 text-base leading-relaxed text-[#1c1b19] placeholder:text-[#76726b] focus-visible:border-[#1c1b19] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1c1b19] disabled:bg-[#f7f5f0] disabled:opacity-60"
            />

            {exampleChips.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="text-xs font-medium text-[#76726b]">Try:</span>
                {exampleChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isDrafting}
                    onClick={() => {
                      setRawInputText(chip);
                      if (errorState) {
                        setErrorState(null);
                      }
                    }}
                    className="py-1 text-left text-sm font-medium text-[#1c1b19] underline decoration-[#d4cec3] underline-offset-4 transition-colors hover:decoration-[#1c1b19] disabled:opacity-50"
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
              <span>
                {isDrafting ? 'Checking usual items & prices…' : 'Draft Order'}
              </span>
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-4 h-4 w-4 text-[#76726b]"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search items in shop price list…"
                className="pl-11"
              />
            </div>

            {catalogLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : catalogError ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 py-1 text-sm font-medium text-[#b33b2e]"
              >
                <span>{catalogError}</span>
                <button
                  type="button"
                  onClick={() => void loadCatalog()}
                  className="text-xs font-semibold text-[#1c1b19] underline underline-offset-4"
                >
                  Retry
                </button>
              </div>
            ) : filteredCatalog.length === 0 ? (
              <p className="py-4 text-center text-sm text-[#76726b]">
                {catalog && catalog.length === 0
                  ? 'No active items in the shop price list yet.'
                  : 'No matching items found.'}
              </p>
            ) : (
              <div className="max-h-80 divide-y divide-[#e6e2da] overflow-y-auto pr-1">
                {filteredCatalog.map((item) => {
                  const qty = selectedQty[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 py-3 ${
                        qty > 0 ? 'bg-[#f7f5f0] px-2.5 rounded-[12px]' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#1c1b19]">
                          {item.canonicalName}
                        </p>
                        <p className="text-xs text-[#76726b] tabular-nums">
                          {formatPaiseToRupees(item.unitPricePaise)} /{' '}
                          {item.defaultUnit}
                        </p>
                      </div>

                      {qty === 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => adjustManualQty(item.id, 1)}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>Add</span>
                        </Button>
                      ) : (
                        <div className="inline-flex items-center rounded-[12px] border border-[#e6e2da] bg-white">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.canonicalName}`}
                            onClick={() => adjustManualQty(item.id, -0.5)}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-l-[12px] text-[#1c1b19] hover:bg-[#f7f5f0]"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="min-w-[54px] text-center text-sm font-semibold text-[#1c1b19] tabular-nums">
                            {qty} {item.defaultUnit}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.canonicalName}`}
                            onClick={() => adjustManualQty(item.id, 0.5)}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-r-[12px] text-[#1c1b19] hover:bg-[#f7f5f0]"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[#e6e2da] pt-3">
              <span className="text-sm font-semibold text-[#1c1b19]">
                Selected ({selectedCount})
              </span>
              <MoneyDisplay paise={selectedTotalPaise} mode="neutral" size="md" />
            </div>

            <Button
              type="button"
              disabled={isDrafting || selectedCount === 0}
              onClick={() => void handleManualDraft()}
              className="w-full"
            >
              <SendHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>
                {isDrafting ? 'Preparing Draft…' : 'Review & Confirm Order'}
              </span>
            </Button>
          </div>
        )}
      </div>

      {clarificationHistory.length > 0 && !pendingClarification ? (
        <div className="space-y-1.5 border-l-2 border-[#d4cec3] pl-3 text-xs text-[#76726b]">
          {clarificationHistory.map((entry, idx) => (
            <p key={idx}>
              <span className="font-medium text-[#4f4c47]">
                {entry.questionText}
              </span>{' '}
              → <span className="font-semibold text-[#1c1b19]">{entry.answerLabel}</span>
            </p>
          ))}
        </div>
      ) : null}

      {pendingClarification || (!isDrafting && draft) ? (
        <InlineDraftReceiptCard
          draft={draft}
          pendingClarification={pendingClarification}
          isResolvingClarification={isResolvingClarification}
          magicToken={magicToken}
          onSelectClarificationOption={(opt) =>
            void handleSelectClarificationOption(opt)
          }
          onSubmitFreeTextClarification={(reply) =>
            void handleSubmitFreeTextClarification(reply)
          }
          onDismissClarification={() => void handleDismissClarification()}
          onChangeOrder={
            draft?.canChangeClarificationChoice
              ? () => void handleReopenClarification()
              : undefined
          }
          onDiscard={() => setDraft(null)}
          onConfirmed={(result) => {
            setDraft(null);
            setRawInputText('');
            setSelectedQty({});
            setPendingClarification(null);
            setErrorState(null);
            onOrderConfirmed(result);
          }}
        />
      ) : null}

      <AlertDialog
        open={Boolean(errorState)}
        onOpenChange={(open) => {
          if (!open) {
            setErrorState(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="mb-1 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 shrink-0 text-[#b33b2e]" aria-hidden="true" />
              <AlertDialogTitle>
                {errorState?.isLlmUnavailable
                  ? 'Smart Drafting Unavailable'
                  : 'Could Not Draft Order'}
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-[#4f4c47]">
              {errorState?.message}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter className="flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setErrorState(null)}
              className="w-full sm:w-auto"
            >
              Close
            </Button>
            {errorState?.isLlmUnavailable ? (
              <Button
                type="button"
                onClick={switchToManualMode}
                className="w-full sm:w-auto"
              >
                <ShoppingBasket className="h-4 w-4" aria-hidden="true" />
                <span>Pick from Price List</span>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  if (mode === 'manual') {
                    void handleManualDraft();
                  } else {
                    void runDraft();
                  }
                }}
                className="w-full sm:w-auto"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Try Again</span>
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
