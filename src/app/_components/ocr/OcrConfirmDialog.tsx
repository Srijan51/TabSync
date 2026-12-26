'use client';

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  PackageCheck,
} from 'lucide-react';
import type {
  LanguageCode,
  OcrCatalogVerification,
  OcrCommitEntry,
  OcrEntryKind,
  OcrExtractedCustomerDto,
  OcrResolvedItemDto,
  PaymentMethod,
} from '@/server/contracts';
import { formatPaiseToRupees } from '../ledger/MoneyDisplay';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import GlideSelect from '../ui/GlideSelect';
import { Input } from '../ui/input';

export interface OcrConfirmDraftRow {
  tempId: string;
  mode: 'create' | 'update_existing' | 'skip';
  existingCustomerId: string;
  matchedBy: 'phone' | 'name' | 'fuzzy_name' | null;
  name: string;
  phone: string;
  preferredLanguage: LanguageCode;
  entryKind: OcrEntryKind;
  amountRupees: string;
  catalogTotalPaise: number;
  catalogVerification: OcrCatalogVerification;
  catalogVerificationNote: string | null;
  isAdvance: boolean;
  isDelivered: boolean;
  paymentMethod: PaymentMethod;
  promisedDate: string;
  promisedAmountRupees: string;
  resolvedItems: OcrResolvedItemDto[];
  itemsSummary: string;
  notes: string;
  rawExcerpt: string;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  autoApprovable: boolean;
  reviewReason: string | null;
}

export function buildEditableRowsFromExtracted(
  extracted: ReadonlyArray<OcrExtractedCustomerDto>,
): OcrConfirmDraftRow[] {
  return extracted.map((e) => ({
    tempId: e.tempId,
    mode: e.matchedCustomer ? 'update_existing' : 'create',
    existingCustomerId: e.matchedCustomer?.id ?? '',
    matchedBy: e.matchedCustomer?.matchType ?? null,
    name: e.matchedCustomer?.name ?? e.name,
    phone: e.phone ?? e.matchedCustomer?.phone ?? '',
    preferredLanguage: e.matchedCustomer?.preferredLanguage ?? e.preferredLanguage,
    entryKind: e.entryKind,
    amountRupees: e.amountPaise > 0 ? (e.amountPaise / 100).toString() : '0',
    catalogTotalPaise: e.catalogTotalPaise,
    catalogVerification: e.catalogVerification,
    catalogVerificationNote: e.catalogVerificationNote,
    isAdvance: e.isAdvance,
    isDelivered: e.isDelivered,
    paymentMethod: 'cash',
    promisedDate: e.promisedDate ?? '',
    promisedAmountRupees:
      e.promisedAmountPaise && e.promisedAmountPaise > 0
        ? (e.promisedAmountPaise / 100).toString()
        : '',
    resolvedItems: e.resolvedItems,
    itemsSummary: e.itemsSummary ?? '',
    notes: e.notes ?? '',
    rawExcerpt: e.rawExcerpt,
    confidence: e.confidence,
    needsReview: e.needsReview,
    autoApprovable: e.autoApprovable,
    reviewReason: e.reviewReason,
  }));
}

export function buildCommitPayloadFromRows(
  rows: ReadonlyArray<OcrConfirmDraftRow>,
): OcrCommitEntry[] {
  return rows.map((row) => {
    if (row.mode === 'skip') {
      return {
        tempId: row.tempId,
        mode: 'skip',
        existingCustomerId: null,
        name: row.name.trim() || 'Skipped',
        phone: null,
        preferredLanguage: row.preferredLanguage,
        entryKind: row.entryKind,
        amountPaise: 0,
        isAdvance: false,
        isDelivered: false,
        paymentMethod: row.paymentMethod,
        promisedDate: null,
        promisedAmountPaise: null,
        resolvedItems: [],
        itemsSummary: null,
        notes: null,
        rawExcerpt: row.rawExcerpt,
      };
    }

    const parsedRupees = Number(row.amountRupees || '0');
    const amountPaise =
      row.entryKind === 'note_only' ? 0 : Math.round(parsedRupees * 100);

    const parsedPromiseRupees = Number(row.promisedAmountRupees || '0');
    const promisedAmountPaise =
      Number.isFinite(parsedPromiseRupees) && parsedPromiseRupees > 0
        ? Math.round(parsedPromiseRupees * 100)
        : null;

    return {
      tempId: row.tempId,
      mode: row.mode,
      existingCustomerId:
        row.mode === 'update_existing' ? row.existingCustomerId : null,
      name: row.name.trim(),
      phone: row.phone.trim() || null,
      preferredLanguage: row.preferredLanguage,
      entryKind: row.entryKind,
      amountPaise,
      isAdvance: row.entryKind === 'opening_balance' ? row.isAdvance : false,
      isDelivered: row.entryKind === 'credit_order' ? row.isDelivered : false,
      paymentMethod: row.paymentMethod,
      promisedDate: row.promisedDate.trim() || null,
      promisedAmountPaise,
      resolvedItems: row.resolvedItems,
      itemsSummary: row.itemsSummary.trim() || null,
      notes: row.notes.trim() || null,
      rawExcerpt: row.rawExcerpt,
    };
  });
}

interface OcrConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageSummary: string;
  rows: OcrConfirmDraftRow[];
  onChangeRows: (nextRows: OcrConfirmDraftRow[]) => void;
  existingCustomers: Array<{
    id: string;
    name: string;
    phone: string;
    balancePaise: number;
    preferredLanguage: LanguageCode;
  }>;
  isCommitting: boolean;
  commitError: string | null;
  onConfirmCommit: (entries: OcrCommitEntry[]) => Promise<void>;
}

export function OcrConfirmDialog({
  open,
  onOpenChange,
  pageSummary,
  rows,
  onChangeRows,
  existingCustomers,
  isCommitting,
  commitError,
  onConfirmCommit,
}: OcrConfirmDialogProps) {
  const [validationError, setValidationError] = useState<string | null>(null);

  const updateRow = (
    tempId: string,
    patch: Partial<OcrConfirmDraftRow>,
  ) => {
    setValidationError(null);
    onChangeRows(
      rows.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)),
    );
  };

  const reviewCount = rows.filter(
    (r) => r.mode !== 'skip' && r.needsReview,
  ).length;
  const activeCount = rows.filter((r) => r.mode !== 'skip').length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isCommitting) {
      return;
    }
    setValidationError(null);

    if (activeCount === 0) {
      setValidationError(
        'Select at least one customer entry to save, or close this popup.',
      );
      return;
    }

    for (const row of rows) {
      if (row.mode === 'skip') {
        continue;
      }

      const trimmedName = row.name.trim();
      if (!trimmedName) {
        setValidationError('Customer name is required for every saved row.');
        return;
      }

      const trimmedPhone = row.phone.trim();
      if (row.mode === 'create' && trimmedPhone.length < 6) {
        setValidationError(
          `Enter a valid phone number (at least 6 digits) to create "${trimmedName}".`,
        );
        return;
      }

      if (row.mode === 'update_existing' && !row.existingCustomerId) {
        setValidationError(
          `Select which existing customer to update for "${trimmedName}".`,
        );
        return;
      }

      const parsedRupees = Number(row.amountRupees || '0');
      if (!Number.isFinite(parsedRupees) || parsedRupees < 0) {
        setValidationError(`Enter a valid non-negative rupee amount for "${trimmedName}".`);
        return;
      }
      const amountPaise =
        row.entryKind === 'note_only' ? 0 : Math.round(parsedRupees * 100);

      if (
        (row.entryKind === 'credit_order' || row.entryKind === 'payment') &&
        amountPaise <= 0
      ) {
        setValidationError(
          `Amount must be greater than ₹0 for "${trimmedName}" (${row.entryKind === 'payment' ? 'Payment' : 'Credit Purchase'}), or switch type to "Note & memory only".`,
        );
        return;
      }

      if (
        row.promisedDate.trim() &&
        !/^\d{4}-\d{2}-\d{2}$/.test(row.promisedDate.trim())
      ) {
        setValidationError(
          `Promised date for "${trimmedName}" must use YYYY-MM-DD format.`,
        );
        return;
      }
    }

    await onConfirmCommit(buildCommitPayloadFromRows(rows));
  };

  const customerSelectOptions = existingCustomers.map((c) => ({
    value: c.id,
    label: `${c.name} (${c.phone})`,
    tag: formatPaiseToRupees(c.balancePaise),
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="mb-4 pr-8">
          <DialogTitle className="font-display text-xl text-[#1c1b19]">
            Verify &amp; Confirm Khata Entries
          </DialogTitle>
          <DialogDescription className="text-sm text-[#4f4c47]">
            {pageSummary}. Matched customers, catalogue totals, and payment promises are pre-checked below.
          </DialogDescription>
        </DialogHeader>

        {reviewCount > 0 ? (
          <p className="mb-4 flex items-start gap-2 text-xs font-medium text-[#7d5714]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {reviewCount} {reviewCount === 1 ? 'entry needs' : 'entries need'} confirmation (name-only match, missing phone, or catalogue price difference).
            </span>
          </p>
        ) : (
          <p className="mb-4 flex items-center gap-2 text-xs font-medium text-[#1b6354]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>All customer details and catalogue prices verified cleanly.</span>
          </p>
        )}

        {(validationError || commitError) ? (
          <div role="alert" className="mb-4 text-sm font-medium text-[#b33b2e]">
            {validationError ?? commitError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-5">
          {rows.map((row, idx) => {
            const isSkipped = row.mode === 'skip';
            const missingNewPhone =
              row.mode === 'create' && row.phone.trim().length < 6;

            return (
              <div
                key={row.tempId}
                className={`space-y-3.5 rounded-[14px] border border-[#e6e2da] bg-[#f7f5f0] p-4 ${
                  isSkipped ? 'opacity-60' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-[#1c1b19]">
                      Entry #{idx + 1}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        row.autoApprovable
                          ? 'text-[#1b6354]'
                          : 'text-[#7d5714]'
                      }`}
                    >
                      · {row.autoApprovable ? 'Verified' : 'Needs Check'}
                    </span>
                    {row.matchedBy === 'phone' ? (
                      <span className="text-xs font-medium text-[#1b6354]">
                        · Phone matched
                      </span>
                    ) : row.matchedBy ? (
                      <span className="text-xs font-medium text-[#7d5714]">
                        · Matched by name
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: 'create', label: 'Create new' },
                        ...(existingCustomers.length > 0
                          ? [{ key: 'update_existing', label: 'Update existing' } as const]
                          : []),
                        { key: 'skip', label: 'Skip' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={isCommitting}
                        onClick={() => updateRow(row.tempId, { mode: opt.key })}
                        className={`cursor-pointer rounded-[8px] px-2.5 py-1 text-xs font-medium transition-colors ${
                          row.mode === opt.key
                            ? 'bg-[#1c1b19] text-white'
                            : 'border border-[#e6e2da] bg-white text-[#4f4c47] hover:bg-[#faf9f6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {row.reviewReason && !isSkipped ? (
                  <p className="text-xs font-medium text-[#7d5714]">
                    {row.reviewReason}
                  </p>
                ) : null}

                {row.rawExcerpt ? (
                  <p className="text-xs text-[#76726b]">
                    Diary text: &ldquo;{row.rawExcerpt}&rdquo;
                  </p>
                ) : null}

                {!isSkipped ? (
                  <div className="space-y-3">
                    {row.resolvedItems.length > 0 ? (
                      <div className="space-y-1.5 rounded-[10px] border border-[#e6e2da] bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1c1b19]">
                            Catalogue Item Check ({row.resolvedItems.filter((i) => i.matchedCatalog).length}/{row.resolvedItems.length} matched)
                          </span>
                          {row.catalogVerificationNote ? (
                            <span
                              className={`text-xs font-medium ${
                                row.catalogVerification === 'verified_exact' ||
                                row.catalogVerification === 'auto_priced'
                                  ? 'text-[#1b6354]'
                                  : 'text-[#7d5714]'
                              }`}
                            >
                              {row.catalogVerificationNote}
                            </span>
                          ) : null}
                        </div>

                        <ul className="space-y-1 text-xs">
                          {row.resolvedItems.map((it, itemIdx) => (
                            <li
                              key={`${row.tempId}-it-${itemIdx}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span
                                className={
                                  it.matchedCatalog
                                    ? 'text-[#4f4c47]'
                                    : 'text-[#7d5714]'
                                }
                              >
                                {it.quantity} {it.unit} {it.itemName}
                                {it.mismatchReason ? ` (${it.mismatchReason})` : ''}
                              </span>
                              <span className="font-medium tabular-nums text-[#1c1b19]">
                                {it.matchedCatalog
                                  ? formatPaiseToRupees(it.lineTotalPaise)
                                  : 'Unmatched'}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {row.catalogVerification === 'price_mismatch' &&
                        row.catalogTotalPaise > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, {
                                amountRupees: (row.catalogTotalPaise / 100).toString(),
                                entryKind: 'credit_order',
                              })
                            }
                            className="mt-1 cursor-pointer text-xs font-semibold text-[#1b6354] hover:underline"
                          >
                            Use catalogue total ({formatPaiseToRupees(row.catalogTotalPaise)})
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {row.mode === 'update_existing' ? (
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Matched Shop Customer *
                        </label>
                        <GlideSelect
                          options={customerSelectOptions}
                          value={row.existingCustomerId}
                          onChange={(val) => {
                            const found = existingCustomers.find((c) => c.id === val);
                            updateRow(row.tempId, {
                              existingCustomerId: val,
                              ...(found
                                ? {
                                    name: found.name,
                                    phone: found.phone,
                                    preferredLanguage: found.preferredLanguage,
                                  }
                                : {}),
                            });
                          }}
                          ariaLabel="Matched Shop Customer"
                          showTags
                          accentColor="#1c1b19"
                          surfaceColor="#ffffff"
                          highlightColor="#f7f5f0"
                          textColor="#1c1b19"
                          size="sm"
                          radius={12}
                          placement="bottom"
                          align="left"
                          disabled={isCommitting}
                        />
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Customer Name *
                        </label>
                        <Input
                          value={row.name}
                          onChange={(e) =>
                            updateRow(row.tempId, { name: e.target.value })
                          }
                          disabled={isCommitting}
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          className={`block text-xs font-medium ${
                            missingNewPhone ? 'text-[#b33b2e]' : 'text-[#4f4c47]'
                          }`}
                        >
                          Phone Number {row.mode === 'create' ? '*' : ''}
                        </label>
                        <Input
                          type="tel"
                          value={row.phone}
                          onChange={(e) =>
                            updateRow(row.tempId, { phone: e.target.value })
                          }
                          placeholder={
                            row.mode === 'create'
                              ? 'Enter 10-digit phone to create'
                              : 'Optional'
                          }
                          disabled={isCommitting}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Ledger Action
                        </label>
                        <GlideSelect
                          options={[
                            {
                              value: 'opening_balance',
                              label:
                                row.mode === 'update_existing'
                                  ? 'Add due / advance delta'
                                  : 'Opening due / advance',
                            },
                            { value: 'credit_order', label: 'Credit purchase' },
                            { value: 'payment', label: 'Payment received' },
                            { value: 'note_only', label: 'Save note & memory only' },
                          ]}
                          value={row.entryKind}
                          onChange={(val) =>
                            updateRow(row.tempId, {
                              entryKind: val as OcrEntryKind,
                            })
                          }
                          ariaLabel="Ledger Action"
                          accentColor="#1c1b19"
                          surfaceColor="#ffffff"
                          highlightColor="#f7f5f0"
                          textColor="#1c1b19"
                          size="sm"
                          radius={12}
                          placement="bottom"
                          align="left"
                          disabled={isCommitting}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Amount (₹)
                        </label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.entryKind === 'note_only' ? '0' : row.amountRupees}
                          onChange={(e) =>
                            updateRow(row.tempId, { amountRupees: e.target.value })
                          }
                          disabled={isCommitting || row.entryKind === 'note_only'}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Language
                        </label>
                        <GlideSelect
                          options={[
                            { value: 'en', label: 'English', tag: 'EN' },
                            { value: 'bn', label: 'বাংলা', tag: 'BN' },
                            { value: 'banglish', label: 'Banglish', tag: 'EN+BN' },
                          ]}
                          value={row.preferredLanguage}
                          onChange={(val) =>
                            updateRow(row.tempId, {
                              preferredLanguage: val as LanguageCode,
                            })
                          }
                          ariaLabel="Preferred Language"
                          showTags
                          accentColor="#1c1b19"
                          surfaceColor="#ffffff"
                          highlightColor="#f7f5f0"
                          textColor="#1c1b19"
                          size="sm"
                          radius={12}
                          placement="bottom"
                          align="left"
                          disabled={isCommitting}
                        />
                      </div>
                    </div>

                    {row.entryKind === 'opening_balance' ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1b6354]">
                        <input
                          type="checkbox"
                          checked={row.isAdvance}
                          onChange={(e) =>
                            updateRow(row.tempId, { isAdvance: e.target.checked })
                          }
                          disabled={isCommitting}
                          className="h-4 w-4 rounded border-[#e6e2da] accent-[#1b6354]"
                        />
                        <span>This amount is Advance Credit (customer overpaid)</span>
                      </label>
                    ) : null}

                    {row.entryKind === 'credit_order' ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1b6354]">
                        <input
                          type="checkbox"
                          checked={row.isDelivered}
                          onChange={(e) =>
                            updateRow(row.tempId, { isDelivered: e.target.checked })
                          }
                          disabled={isCommitting}
                          className="h-4 w-4 rounded border-[#e6e2da] accent-[#1b6354]"
                        />
                        <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Already delivered (mark order delivered immediately)</span>
                      </label>
                    ) : null}

                    {row.entryKind === 'payment' ? (
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-medium text-[#4f4c47]">Mode:</span>
                        {(['cash', 'upi'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              updateRow(row.tempId, { paymentMethod: m })
                            }
                            className={`cursor-pointer rounded-[8px] px-2.5 py-1 font-medium uppercase ${
                              row.paymentMethod === m
                                ? 'bg-[#1b6354] text-white'
                                : 'border border-[#e6e2da] bg-white text-[#4f4c47]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Items Written
                        </label>
                        <Input
                          value={row.itemsSummary}
                          onChange={(e) =>
                            updateRow(row.tempId, { itemsSummary: e.target.value })
                          }
                          placeholder="e.g., 5 kg rice, 1 L oil"
                          disabled={isCommitting}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-[#4f4c47]">
                          Khata Note (Saved to DB &amp; Geniffy)
                        </label>
                        <Input
                          value={row.notes}
                          onChange={(e) =>
                            updateRow(row.tempId, { notes: e.target.value })
                          }
                          placeholder="e.g., Will settle Saturday evening"
                          disabled={isCommitting}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="flex items-center gap-1.5 text-xs font-medium text-[#7d5714]">
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Auto-Schedule Payment Promise Date</span>
                        </label>
                        <Input
                          type="date"
                          value={row.promisedDate}
                          onChange={(e) =>
                            updateRow(row.tempId, { promisedDate: e.target.value })
                          }
                          disabled={isCommitting}
                        />
                      </div>

                      {row.promisedDate ? (
                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-[#4f4c47]">
                            Promised Amount (₹, optional)
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.promisedAmountRupees}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                promisedAmountRupees: e.target.value,
                              })
                            }
                            placeholder="Defaults to entry/due amount"
                            disabled={isCommitting}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#e6e2da] pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={isCommitting}
              onClick={() => onOpenChange(false)}
            >
              Review Later
            </Button>
            <Button type="submit" disabled={isCommitting || activeCount === 0}>
              {isCommitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Saving &amp; Updating Memory…</span>
                </>
              ) : (
                <span>
                  Confirm &amp; Save ({activeCount})
                </span>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
