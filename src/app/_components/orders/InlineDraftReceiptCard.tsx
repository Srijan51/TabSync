'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, MessageSquareWarning, Minus, Plus, Sparkles, X } from 'lucide-react';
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
import { DraftWarningBanner } from './DraftWarningBanner';

interface EditableDraftItem extends OrderItemDto {
  priceInputRupees: string;
}

export interface InlineDraftReceiptCardProps {
  draft: DraftOrderResponse;
  magicToken?: string;
  onDiscard: () => void;
  onAskPartPayment?: () => void;
  onConfirmed: (result: {
    orderId: string;
    status?: 'confirmed' | 'needs_owner_approval';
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
  onAskPartPayment,
  onConfirmed,
}: InlineDraftReceiptCardProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<EditableDraftItem[]>(() =>
    toEditableItems(draft.items),
  );
  const [idempotencyKey] = useState<string>(createIdempotencyKey);
  const [isConfirming, setIsConfirming] = useState(false);
  const [overrideNote, setOverrideNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const ownerWarning = !magicToken ? draft.ownerCreditWarning ?? null : null;
  const isCustomerOrder = Boolean(magicToken);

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
        status: 'confirmed' | 'needs_owner_approval';
        customerMessage?: string;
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
          ...(overrideNote.trim() ? { overrideNote: overrideNote.trim() } : {}),
        }),
      });

      if (res.status === 'needs_owner_approval') {
        showToast({
          title: 'Order sent for confirmation',
          description:
            res.customerMessage ??
            'Your order has been sent to the shop for confirmation.',
          variant: 'default',
        });
      } else {
        showToast({
          title: `Order confirmed (${formatPaiseToRupees(res.totalPaise)})`,
          description:
            res.memorySyncStatus === 'pending'
              ? 'Saved to ledger; memory will sync once online.'
              : 'Added to shop checklist and khata.',
          variant: 'success',
        });
      }

      onConfirmed({
        orderId: res.orderId,
        status: res.status,
        totalPaise: res.totalPaise,
        newBalancePaise: res.newBalancePaise,
        memoryLearningUntil: res.memoryLearningUntil,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not confirm order. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !isConfirming) {
          onDiscard();
        }
      }}
    >
      <AlertDialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto space-y-4">
        <AlertDialogHeader className="border-b border-[#e6e2da] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <AlertDialogTitle>Draft Receipt</AlertDialogTitle>
              <AlertDialogDescription>
                Review items and prices before confirming.
              </AlertDialogDescription>
            </div>
            {draft.draftedFromMemory ? (
              <Badge variant="learning">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Drafted from memory</span>
              </Badge>
            ) : null}
            {draft.usedOrderHistoryFallback ? (
              <Badge variant="default">Recent order history included</Badge>
            ) : null}
          </div>
        </AlertDialogHeader>

        <DraftWarningBanner warnings={draft.warnings} />

        {errorMsg ? (
          <p
            role="alert"
            className="text-sm font-medium text-[#b33b2e]"
          >
            {errorMsg}
          </p>
        ) : null}

        {items.length === 0 ? (
          <div className="py-4 text-center">
            <p className="text-base font-semibold text-[#1c1b19]">
              No items drafted yet
            </p>
            <p className="mt-1 text-sm text-[#76726b]">
              Edit your order text or pick items from the shop price list.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#e6e2da]">
            {items.map((item) => (
              <div key={item.id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-[#1c1b19]">
                      {item.itemName}
                    </p>
                    {item.ambiguityNote ? (
                      <p className="text-xs text-[#76726b]">{item.ambiguityNote}</p>
                    ) : null}
                    {!item.isUnpriced ? (
                      <p className="text-sm text-[#76726b] tabular-nums">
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
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[12px] text-[#76726b] hover:bg-[#f7f5f0] hover:text-[#b33b2e]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-[12px] border border-[#e6e2da] bg-[#f7f5f0]">
                    <button
                      type="button"
                      aria-label={`Decrease ${item.itemName}`}
                      disabled={isConfirming || item.quantity <= 0.5}
                      onClick={() => updateItemQty(item.id, -0.5)}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-l-[12px] text-[#1c1b19] hover:bg-[#e6e2da]/60 disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[72px] text-center text-sm font-semibold text-[#1c1b19] tabular-nums">
                      {item.quantity} {item.unit}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase ${item.itemName}`}
                      disabled={isConfirming}
                      onClick={() => updateItemQty(item.id, 0.5)}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-r-[12px] text-[#1c1b19] hover:bg-[#e6e2da]/60"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  {item.isUnpriced && isCustomerOrder ? (
                    <p className="text-sm font-medium text-[#b33b2e]">
                      Not available — this item is not in the shop catalogue.
                      Remove it to continue.
                    </p>
                  ) : null}

                  {item.isUnpriced && !isCustomerOrder ? (
                    <div className="flex flex-1 items-center gap-1.5">
                      <span className="text-sm font-medium text-[#1c1b19] whitespace-nowrap">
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
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 border-t border-[#e6e2da] pt-3">
          <div className="flex items-center justify-between text-base">
            <span className="font-semibold text-[#1c1b19]">Order Total</span>
            <MoneyDisplay paise={orderTotalPaise} mode="neutral" size="md" />
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-[#76726b]">Current Balance</span>
            <MoneyDisplay paise={draft.currentBalancePaise} size="sm" />
          </div>
          <div className="flex items-center justify-between border-t border-[#e6e2da] pt-2.5 text-base">
            <span className="font-semibold text-[#1c1b19]">After This Order</span>
            <MoneyDisplay paise={projectedBalancePaise} size="md" />
          </div>
        </div>

        {ownerWarning && ownerWarning.warningSummary ? (
          <div
            role="status"
            className={
              ownerWarning.level === 'high'
                ? 'space-y-2.5 rounded-[12px] border border-[#b33b2e]/30 bg-[#fdf3f2] p-3.5 text-sm text-[#1c1b19]'
                : 'space-y-2.5 rounded-[12px] border border-[#b87314]/30 bg-[#fef8ec] p-3.5 text-sm text-[#1c1b19]'
            }
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={
                  ownerWarning.level === 'high'
                    ? 'mt-0.5 h-4 w-4 shrink-0 text-[#b33b2e]'
                    : 'mt-0.5 h-4 w-4 shrink-0 text-[#b87314]'
                }
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold text-[#0f172b]">
                  {ownerWarning.warningSummary} Approve this order anyway?
                </p>
                {ownerWarning.reasons.length > 1 ? (
                  <ul className="list-disc pl-4 text-xs text-[#45556c]">
                    {ownerWarning.reasons.slice(1).map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
            <Input
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder="Optional override note (e.g. paid cash yesterday)"
              disabled={isConfirming}
            />
          </div>
        ) : null}

        <AlertDialogFooter className="mt-2 flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={isConfirming}
            onClick={onDiscard}
            className="w-full sm:w-auto"
          >
            {ownerWarning ? 'Decline' : 'Cancel'}
          </Button>
          {ownerWarning && onAskPartPayment ? (
            <Button
              type="button"
              variant="outline"
              disabled={isConfirming}
              onClick={onAskPartPayment}
              className="w-full sm:w-auto"
            >
              <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
              <span>Ask for part-payment</span>
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="w-full sm:flex-1"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>
              {isConfirming
                ? 'Confirming…'
                : hasUnpricedItems
                  ? 'Enter Missing Prices to Confirm'
                  : ownerWarning
                    ? 'Approve'
                    : 'Confirm Order'}
            </span>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
