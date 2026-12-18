'use client';

import { useCallback, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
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
  DraftOrderResponse,
  OrderSource,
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
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
    isLlmUnavailable?: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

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
    setCopiedId(false);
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
              ? 'Smart drafting is unavailable right now. Pick items from the price list or try again.'
              : err.message,
          requestId: err.requestId,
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
        requestId: err instanceof ApiClientError ? err.requestId : undefined,
      });
    } finally {
      setIsDrafting(false);
    }
  };

  const handleCopyId = async () => {
    if (!errorState?.requestId) {
      return;
    }
    try {
      await navigator.clipboard.writeText(errorState.requestId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // Ignore clipboard failures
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
      <div className="space-y-4 rounded-[20px] border border-black bg-white p-6">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-full border-[1.5px] border-black bg-[#fff6d2] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('ai');
              setErrorState(null);
            }}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-bold transition-colors cursor-pointer ${mode === 'ai'
              ? 'bg-[#ffd801] text-black border border-black'
              : 'text-black hover:bg-black/5'
              }`}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Quick Text</span>
          </button>
          <button
            type="button"
            onClick={switchToManualMode}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-bold transition-colors cursor-pointer ${mode === 'manual'
              ? 'bg-[#ffd801] text-black border border-black'
              : 'text-black hover:bg-black/5'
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
              className="block font-display text-lg font-extrabold text-black"
            >
              Type Order (English, বাংলা, or Banglish)
            </label>

            <textarea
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
              className="w-full rounded-[16px] border-[1.5px] border-[#cccbc7] bg-white p-4 text-base leading-relaxed text-black placeholder:text-[#666664] focus-visible:border-black focus-visible:outline-none disabled:opacity-60"
            />

            {exampleChips.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="text-xs font-medium text-[#666664]">Try:</span>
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
                    className="py-1 text-left text-sm font-medium text-black underline decoration-[#cccbc7] underline-offset-4 transition-colors hover:decoration-black disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            ) : null}

            {!isDrafting ? null : null}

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
                className="pointer-events-none absolute left-4 h-4 w-4 text-[#666664]"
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
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : catalogError ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 border-l-2 border-black pl-3 py-1 text-sm font-medium text-black"
              >
                <span>{catalogError}</span>
                <button
                  type="button"
                  onClick={() => void loadCatalog()}
                  className="text-xs font-bold underline underline-offset-4"
                >
                  Retry
                </button>
              </div>
            ) : filteredCatalog.length === 0 ? (
              <p className="py-4 text-center text-sm text-[#666664]">
                {catalog && catalog.length === 0
                  ? 'No active items in the shop price list yet.'
                  : 'No matching items found.'}
              </p>
            ) : (
              <div className="max-h-80 divide-y divide-[#cccbc7] overflow-y-auto pr-1">
                {filteredCatalog.map((item) => {
                  const qty = selectedQty[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 py-3 ${qty > 0 ? 'bg-[#fff6d2]/50 px-2' : ''
                        }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-black">
                          {item.canonicalName}
                        </p>
                        <p className="font-mono text-xs text-[#666664]">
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
                        <div className="inline-flex items-center rounded-full border-[1.5px] border-black bg-white">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.canonicalName}`}
                            onClick={() => adjustManualQty(item.id, -0.5)}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-full text-black"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="min-w-[54px] text-center font-mono text-sm font-bold tabular-nums">
                            {qty} {item.defaultUnit}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.canonicalName}`}
                            onClick={() => adjustManualQty(item.id, 0.5)}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-full text-black"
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

            <div className="flex items-center justify-between border-t border-black pt-3">
              <span className="text-sm font-bold text-black">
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

      {!isDrafting && draft ? (
        <InlineDraftReceiptCard
          key={draft.draftOrderId}
          draft={draft}
          magicToken={magicToken}
          onDiscard={() => setDraft(null)}
          onConfirmed={(result) => {
            setDraft(null);
            setRawInputText('');
            setSelectedQty({});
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
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-[#ffd801]">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <AlertDialogTitle>
                {errorState?.isLlmUnavailable
                  ? 'Smart Drafting Unavailable'
                  : 'Could Not Draft Order'}
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-black">
              {errorState?.message}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {errorState?.requestId ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-[#666664]">
                Ref: {errorState.requestId}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-black px-3 text-xs font-bold text-black hover:bg-[#fff6d2]"
              >
                {copiedId ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy ID</span>
                  </>
                )}
              </button>
            </div>
          ) : null}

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
