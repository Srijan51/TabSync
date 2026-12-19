'use client';

import { useState, type FormEvent } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import type { OrderDto } from '@/server/contracts';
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
import {
  MoneyDisplay,
  paiseToInputRupees,
  rupeesInputToPaise,
} from './MoneyDisplay';

interface EditableRow {
  key: string;
  catalogItemId: string | null;
  itemName: string;
  quantity: number;
  unit: string;
  priceRupees: string;
}

export interface EditOrderSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: OrderDto | null;
  onSaved: (result: {
    newBalancePaise: number;
    memoryLearningUntil: string | null;
  }) => void;
}

function toEditableRows(order: OrderDto | null): EditableRow[] {
  if (!order) {
    return [];
  }
  return order.items.map((item, idx) => ({
    key: item.id || `row-${idx}`,
    catalogItemId: item.catalogItemId,
    itemName: item.itemName,
    quantity: item.quantity,
    unit: item.unit,
    priceRupees: paiseToInputRupees(item.unitPricePaise),
  }));
}

export function EditOrderSheet({
  open,
  onOpenChange,
  order,
  onSaved,
}: EditOrderSheetProps) {
  const { showToast } = useToast();
  const [rows, setRows] = useState<EditableRow[]>(() => toEditableRows(order));
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setRows(toEditableRows(order));
      setReason('');
      setErrorMsg(null);
    }
    onOpenChange(next);
  };

  const updateRow = (key: string, patch: Partial<EditableRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const removeRow = (key: string) => {
    setRows((prev) => prev.filter((row) => row.key !== key));
  };

  const addBlankRow = () => {
    setRows((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${Math.random()}`,
        catalogItemId: null,
        itemName: '',
        quantity: 1,
        unit: 'pcs',
        priceRupees: '',
      },
    ]);
  };

  const computedTotalPaise = rows.reduce((sum, row) => {
    const unitPaise = rupeesInputToPaise(row.priceRupees);
    if (unitPaise === null || unitPaise < 0 || row.quantity <= 0) {
      return sum;
    }
    return sum + Math.round(row.quantity * unitPaise);
  }, 0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order || isSubmitting) {
      return;
    }

    const cleanReason = reason.trim();
    if (!cleanReason) {
      setErrorMsg('Please enter a reason for editing this order.');
      return;
    }
    if (rows.length === 0) {
      setErrorMsg('Order must have at least one item (or cancel the order instead).');
      return;
    }

    const payloadItems = [];
    for (const row of rows) {
      const cleanName = row.itemName.trim();
      const unitPaise = rupeesInputToPaise(row.priceRupees);
      if (!cleanName || !row.unit.trim() || row.quantity <= 0) {
        setErrorMsg('Every item needs a name, unit, and quantity above zero.');
        return;
      }
      if (unitPaise === null || unitPaise <= 0) {
        setErrorMsg(`Please enter a valid price above ₹0 for "${cleanName}".`);
        return;
      }
      payloadItems.push({
        catalogItemId: row.catalogItemId,
        itemName: cleanName,
        quantity: row.quantity,
        unit: row.unit.trim(),
        unitPricePaise: unitPaise,
      });
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: true;
        newBalancePaise: number;
        memoryLearningUntil: string | null;
      }>(`/api/owner/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          reason: cleanReason,
          items: payloadItems,
        }),
      });

      showToast({
        title: 'Order updated',
        description: 'Revision saved and customer balance recalculated.',
        variant: 'success',
      });
      onSaved({
        newBalancePaise: res.newBalancePaise,
        memoryLearningUntil: res.memoryLearningUntil,
      });
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not update order. Please try again.';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <SheetHeader>
            <SheetTitle>Edit Order</SheetTitle>
            <SheetDescription>
              Adjust quantities or prices. Previous items stay saved in revision history.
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

          <div className="divide-y divide-[#e2e8f0] rounded-[12px] border border-[#e2e8f0] bg-white">
            {rows.map((row) => (
              <div
                key={row.key}
                className="space-y-2.5 p-4"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={row.itemName}
                    onChange={(e) => updateRow(row.key, { itemName: e.target.value })}
                    placeholder="Item name"
                    disabled={isSubmitting}
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Remove item"
                    disabled={isSubmitting}
                    onClick={() => removeRow(row.key)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-[12px] border border-[#e2e8f0] bg-[#f1f5f9]">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={isSubmitting || row.quantity <= 0.5}
                      onClick={() =>
                        updateRow(row.key, {
                          quantity: Math.max(0.5, Number((row.quantity - 0.5).toFixed(3))),
                        })
                      }
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-l-[12px] text-[#0f172b] hover:bg-[#e2e8f0]/60 disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[64px] text-center text-sm font-semibold text-[#0f172b] tabular-nums">
                      {row.quantity} {row.unit}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      disabled={isSubmitting}
                      onClick={() =>
                        updateRow(row.key, {
                          quantity: Number((row.quantity + 0.5).toFixed(3)),
                        })
                      }
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-r-[12px] text-[#0f172b] hover:bg-[#e2e8f0]/60"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-1 items-center gap-1.5">
                    <span className="text-sm font-medium text-[#62748e]">₹</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={row.priceRupees}
                      onChange={(e) =>
                        updateRow(row.key, { priceRupees: e.target.value })
                      }
                      placeholder="Price"
                      disabled={isSubmitting}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={addBlankRow}
            disabled={isSubmitting}
            className="w-full"
          >
            + Add Another Item
          </Button>

          <div className="flex items-center justify-between border-t border-[#e2e8f0] pt-3">
            <span className="text-sm font-semibold text-[#0f172b]">New Order Total</span>
            <MoneyDisplay paise={computedTotalPaise} mode="neutral" size="md" />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#0f172b]">
              Reason for Edit <span aria-hidden="true">*</span>
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Customer asked for 3kg instead of 2kg"
              disabled={isSubmitting}
              required
            />
          </div>

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? 'Saving Changes…' : 'Save Order Changes'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
