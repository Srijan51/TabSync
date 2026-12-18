'use client';

import { useState } from 'react';
import { CheckCircle2, Minus, Plus, Sparkles, X } from 'lucide-react';
import type { DraftOrderResponse, OrderItemDto } from '@/server/contracts';
import {
  apiRequest,
  ApiClientError,
  createIdempotencyKey,
} from '../api-client';
import { useToast } from '../global/ToastProvider';
import {
  formatPaiseToRupees,
  MoneyDisplay,
  paiseToInputRupees,
  rupeesInputToPaise,
} from '../ledger/MoneyDisplay';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { DraftWarningBanner } from './DraftWarningBanner';

interface EditableDraftItem extends OrderItemDto {
  priceInputRupees: string;
}

export interface InlineDraftReceiptCardProps {
  draft: DraftOrderResponse;
  magicToken?: string;
  onDiscard: () => void;
  onConfirmed: (result: {
    orderId: string;
    totalPaise: number;
    newBalancePaise: number;
    memoryLearningUntil: string | null;
  }) => void;
}

function toEditableItems(items: ReadonlyArray<OrderItemDto>): EditableDraftItem[] {
  return items.map((item) => ({
    ...item,
    priceInputRupees:
      item.isUnpriced || item.unitPricePaise <= 0
        ? ''
        : paiseToInputRupees(item.unitPricePaise),
  }));
}

export function InlineDraftReceiptCard({
  draft,
  magicToken,
  onDiscard,
  onConfirmed,
}: InlineDraftReceiptCardProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<EditableDraftItem[]>(() =>
    toEditableItems(draft.items),
  );
  const [idempotencyKey] = useState<string>(createIdempotencyKey);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateItemQty = (id: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) {
          return item;
        }
        const nextQty = Math.max(0.5, Number((item.quantity + delta).toFixed(3)));
        const nextLineTotal = Math.round(nextQty * item.unitPricePaise);
        return {
          ...item,
          quantity: nextQty,
          lineTotalPaise: nextLineTotal,
        };
      }),
    );
  };

  const updateUnpricedValue = (id: string, rawRupees: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) {
          return item;
        }
        const paise = rupeesInputToPaise(rawRupees);
        const validPaise = paise !== null && paise > 0 ? paise : 0;
        return {
          ...item,
          priceInputRupees: rawRupees,
          unitPricePaise: validPaise,
          lineTotalPaise: Math.round(item.quantity * validPaise),
        };
      }),
    );
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const orderTotalPaise = items.reduce(
    (sum, item) => sum + item.lineTotalPaise,
    0,
  );
  const projectedBalancePaise = draft.currentBalancePaise + orderTotalPaise;
  const hasUnpricedItems = items.some((item) => item.unitPricePaise <= 0);
  const canConfirm = items.length > 0 && !hasUnpricedItems && !isConfirming;

  const handleConfirm = async () => {
    if (!canConfirm) {
      return;
    }

    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: true;
        orderId: string;
        totalPaise: number;
        newBalancePaise: number;
        memorySyncStatus: string;
        memoryLearningUntil: string | null;
      }>(`/api/orders/${draft.draftOrderId}/confirm`, {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
          ...(magicToken ? { 'X-Magic-Token': magicToken } : {}),
        },
        body: JSON.stringify({
          items: items.map((item) => ({
            catalogItemId: item.catalogItemId,
            itemName: item.itemName,
            quantity: item.quantity,
            unit: item.unit,
            unitPricePaise: item.unitPricePaise,
          })),
        }),
      });

      showToast({
        title: `Order confirmed (${formatPaiseToRupees(res.totalPaise)})`,
        description:
          res.memorySyncStatus === 'pending'
            ? 'Saved to ledger; memory will sync once online.'
            : 'Added to shop checklist and khata.',
        variant: 'success',
      });

      onConfirmed({
        orderId: res.orderId,
        totalPaise: res.totalPaise,
        newBalancePaise: res.newBalancePaise,
        memoryLearningUntil: res.memoryLearningUntil,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
          : 'Could not confirm order. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div className="space-y-4 rounded-[20px] border-[1.5px] border-black bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black pb-3">
        <div>
          <h3 className="font-display text-lg font-extrabold text-black">
            Draft Receipt
          </h3>
          <p className="text-sm text-[#666664]">
            Review items and prices before confirming.
          </p>
        </div>
        {draft.draftedFromMemory ? (
          <Badge variant="advance">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Drafted from memory, please check</span>
          </Badge>
        ) : null}
      </div>

      <DraftWarningBanner warnings={draft.warnings} />

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-[16px] border-[1.5px] border-black bg-[#fff6d2] p-3.5 text-sm font-medium text-black"
        >
          {errorMsg}
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-[16px] border-[1.5px] border-dashed border-[#cccbc7] bg-[#fff6d2]/60 p-5 text-center">
          <p className="font-display text-base font-bold text-black">
            No items drafted yet
          </p>
          <p className="mt-1 text-sm text-[#666664]">
            Type specific items and quantities above (e.g., &ldquo;2 kg atta, 1L mustard oil&rdquo;) and tap Draft Order.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#cccbc7]">
          {items.map((item) => (
            <div key={item.id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-black">
                    {item.itemName}
                  </p>
                  {item.ambiguityNote ? (
                    <p className="text-xs text-[#666664]">{item.ambiguityNote}</p>
                  ) : null}
                  {!item.isUnpriced ? (
                    <p className="font-mono text-sm text-[#666664] tabular-nums">
                      {formatPaiseToRupees(item.unitPricePaise)} / {item.unit}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <MoneyDisplay
                    paise={item.lineTotalPaise}
                    mode="neutral"
                    size="md"
                    showLabel={false}
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${item.itemName}`}
                    disabled={isConfirming}
                    onClick={() => removeItem(item.id)}
                    className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full border border-transparent text-black hover:border-black hover:bg-[#fff6d2]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center rounded-full border-[1.5px] border-black bg-[#fff6d2]">
                  <button
                    type="button"
                    aria-label={`Decrease ${item.itemName}`}
                    disabled={isConfirming || item.quantity <= 0.5}
                    onClick={() => updateItemQty(item.id, -0.5)}
                    className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-l-full text-black disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-[72px] text-center font-mono text-base font-medium tabular-nums">
                    {item.quantity} {item.unit}
                  </span>
                  <button
                    type="button"
                    aria-label={`Increase ${item.itemName}`}
                    disabled={isConfirming}
                    onClick={() => updateItemQty(item.id, 0.5)}
                    className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-r-full text-black"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {item.isUnpriced ? (
                  <div className="flex flex-1 items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-black whitespace-nowrap">
                      ₹ / {item.unit}:
                    </span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={item.priceInputRupees}
                      onChange={(e) => updateUnpricedValue(item.id, e.target.value)}
                      placeholder="Enter ₹"
                      disabled={isConfirming}
                      className="border-black bg-[#fff6d2]/60"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 rounded-[16px] border border-black bg-[#fff6d2] p-4">
        <div className="flex items-center justify-between text-base">
          <span className="font-bold text-black">Order Total</span>
          <MoneyDisplay paise={orderTotalPaise} mode="neutral" size="md" />
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-[#666664]">Current Balance</span>
          <MoneyDisplay paise={draft.currentBalancePaise} size="sm" />
        </div>
        <div className="flex items-center justify-between border-t border-black pt-2.5 text-base">
          <span className="font-bold text-black">After This Order</span>
          <MoneyDisplay paise={projectedBalancePaise} size="md" />
        </div>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          disabled={isConfirming}
          onClick={onDiscard}
          className="sm:w-1/3"
        >
          Edit Text
        </Button>
        <Button
          type="button"
          disabled={!canConfirm}
          onClick={handleConfirm}
          className="flex-1"
        >
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <span>
            {isConfirming
              ? 'Confirming…'
              : hasUnpricedItems
                ? 'Enter Missing Prices to Confirm'
                : 'Confirm Order'}
          </span>
        </Button>
      </div>
    </div>
  );
}
