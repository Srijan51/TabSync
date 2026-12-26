'use client';

import { useState } from 'react';
import { CalendarClock, CheckCircle2, ShieldAlert } from 'lucide-react';
import type { CreditOverrideDto, PaymentPatternDto } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { useToast } from '../global/ToastProvider';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  formatPaiseToRupees,
  paiseToInputRupees,
  rupeesInputToPaise,
} from './MoneyDisplay';

export interface PaymentPatternCardProps {
  customerId: string;
  customerName: string;
  pattern: PaymentPatternDto;
  overrides: CreditOverrideDto[];
  onUpdated: () => void;
}

export function PaymentPatternCard({
  customerId,
  customerName,
  pattern,
  overrides,
  onUpdated,
}: PaymentPatternCardProps) {
  const { showToast } = useToast();
  const [overrideNote, setOverrideNote] = useState('');
  const [isSavingOverride, setIsSavingOverride] = useState(false);

  const [editingLimit, setEditingLimit] = useState(false);
  const [limitInput, setLimitInput] = useState(
    pattern.stats.creditLimitPaise
      ? paiseToInputRupees(pattern.stats.creditLimitPaise)
      : '',
  );
  const [isSavingLimit, setIsSavingLimit] = useState(false);

  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(
    null,
  );
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [isRescheduling, setIsRescheduling] = useState(false);
  const totalPromisesCount = pattern.judgedPromises.filter(
    (promise) => promise.computedStatus !== 'cancelled',
  ).length;

  const handleSaveOverride = async () => {
    if (!overrideNote.trim() || isSavingOverride) return;
    setIsSavingOverride(true);
    try {
      await apiRequest(`/api/owner/customers/${customerId}/overrides`, {
        method: 'POST',
        body: JSON.stringify({ note: overrideNote.trim() }),
      });
      setOverrideNote('');
      showToast({
        title: 'Override note saved to history',
        variant: 'success',
      });
      onUpdated();
    } catch (err) {
      showToast({
        title: 'Could not save override',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSavingOverride(false);
    }
  };

  const handleSaveCreditLimit = async () => {
    if (isSavingLimit) return;
    const trimmed = limitInput.trim();
    const nextPaise = trimmed ? rupeesInputToPaise(trimmed) : null;
    if (trimmed && (nextPaise === null || nextPaise <= 0)) {
      showToast({
        title: 'Invalid credit limit',
        description: 'Enter a positive rupee amount or leave blank to clear.',
        variant: 'error',
      });
      return;
    }

    setIsSavingLimit(true);
    try {
      await apiRequest(`/api/owner/customers/${customerId}/credit-limit`, {
        method: 'PATCH',
        body: JSON.stringify({ creditLimitPaise: nextPaise }),
      });
      setEditingLimit(false);
      showToast({
        title: nextPaise ? 'Credit limit updated' : 'Credit limit cleared',
        variant: 'success',
      });
      onUpdated();
    } catch (err) {
      showToast({
        title: 'Could not update credit limit',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSavingLimit(false);
    }
  };

  const handleReschedule = async (promiseId: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rescheduleDate) || isRescheduling) return;
    setIsRescheduling(true);
    try {
      await apiRequest(`/api/owner/promises/${promiseId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ newPromisedDate: rescheduleDate }),
      });
      setRescheduleTargetId(null);
      setRescheduleDate('');
      showToast({
        title: 'Promise rescheduled',
        variant: 'success',
      });
      onUpdated();
    } catch (err) {
      showToast({
        title: 'Could not reschedule promise',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsRescheduling(false);
    }
  };

  return (
    <section className="space-y-4 rounded-[12px] border border-[#e6e2da] bg-white p-5 shadow-[0_10px_15px_-3px_rgba(28,27,25,0.06),0_4px_6px_-4px_rgba(28,27,25,0.05)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#0c2764]" aria-hidden="true" />
          <h3 className="text-base font-bold text-[#1c1b19]">
            Payment Pattern
          </h3>
        </div>
        {pattern.showLabel ? (
          <Badge
            variant={
              pattern.level === 'high'
                ? 'due'
                : pattern.level === 'watch'
                  ? 'warning'
                  : 'advance'
            }
          >
            {pattern.level === 'high'
              ? 'High'
              : pattern.level === 'watch'
                ? 'Watch'
                : 'Normal'}
          </Badge>
        ) : (
          <span className="text-xs text-[#76726b]">
            Not enough history ({pattern.stats.historyCount}/3)
          </span>
        )}
      </div>

      {pattern.reasons.length > 0 ? (
        <ul className="space-y-1 rounded-[10px] border border-[#e6e2da] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1b19]">
          {pattern.reasons.map((reason) => (
            <li key={reason} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#b87314]" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-sm text-[#4f4c47]">
          <CheckCircle2 className="h-4 w-4 text-[#1b6354]" aria-hidden="true" />
          <span>
            {pattern.level === 'not_enough_history'
              ? `Fewer than 3 settled orders or promises for ${customerName}.`
              : 'No missed promises or overdue flags.'}
          </span>
        </p>
      )}

      <div className="grid grid-cols-3 gap-2 border-t border-[#e6e2da] pt-3 text-center text-xs">
        <div>
          <p className="text-[#76726b]">Avg days to pay</p>
          <p className="mt-0.5 text-sm font-bold text-[#1c1b19] tabular-nums">
            {pattern.stats.avgDaysToPay !== null
              ? `${pattern.stats.avgDaysToPay}d`
              : '—'}
          </p>
        </div>
        <div>
          <p className="text-[#76726b]">Kept / Total promises</p>
          <p className="mt-0.5 text-sm font-bold text-[#1c1b19] tabular-nums">
            {pattern.stats.keptPromisesCount} / {totalPromisesCount}
          </p>
        </div>
        <div>
          <p className="text-[#76726b]">Credit limit</p>
          <button
            type="button"
            onClick={() => {
              setLimitInput(
                pattern.stats.creditLimitPaise
                  ? paiseToInputRupees(pattern.stats.creditLimitPaise)
                  : '',
              );
              setEditingLimit((prev) => !prev);
            }}
            className="mt-0.5 cursor-pointer text-sm font-bold text-[#0c2764] hover:underline tabular-nums"
          >
            {pattern.stats.creditLimitPaise
              ? formatPaiseToRupees(pattern.stats.creditLimitPaise)
              : 'Set limit'}
          </button>
        </div>
      </div>

      {editingLimit ? (
        <div className="flex items-center gap-2 border-t border-[#e6e2da] pt-3">
          <Input
            type="number"
            min="1"
            step="1"
            value={limitInput}
            onChange={(e) => setLimitInput(e.target.value)}
            placeholder="Limit in ₹ (blank to clear)"
            disabled={isSavingLimit}
          />
          <Button
            type="button"
            size="sm"
            disabled={isSavingLimit}
            onClick={() => void handleSaveCreditLimit()}
          >
            Save
          </Button>
        </div>
      ) : null}

      {pattern.judgedPromises.length > 0 ? (
        <div className="space-y-2 border-t border-[#e6e2da] pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#76726b]">
            Promise Timeline
          </p>
          <div className="space-y-2">
            {pattern.judgedPromises.slice(0, 6).map((jp) => (
              <div
                key={jp.id}
                className="space-y-1.5 rounded-[10px] border border-[#e6e2da] px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#1c1b19] tabular-nums">
                      {jp.formattedDate}
                    </span>
                    <span className="text-[#4f4c47] tabular-nums">
                      {formatPaiseToRupees(jp.promisedAmountPaise)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        jp.computedStatus === 'kept'
                          ? 'advance'
                          : jp.computedStatus === 'broken'
                            ? 'due'
                            : jp.computedStatus === 'partly_kept'
                              ? 'warning'
                              : 'default'
                      }
                    >
                      {jp.computedStatus.replace('_', ' ')}
                    </Badge>
                    {jp.computedStatus === 'open' ||
                    jp.computedStatus === 'broken' ||
                    jp.computedStatus === 'partly_kept' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleTargetId(
                            rescheduleTargetId === jp.id ? null : jp.id,
                          );
                          setRescheduleDate('');
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0c2764] hover:underline"
                      >
                        <CalendarClock className="h-3 w-3" aria-hidden="true" />
                        <span>Reschedule</span>
                      </button>
                    ) : null}
                  </div>
                </div>
                {jp.computedStatus === 'partly_kept' ? (
                  <p className="text-[#7d5714]">
                    Paid {formatPaiseToRupees(jp.paidAmountPaise)} · Remaining{' '}
                    {formatPaiseToRupees(jp.remainingPaise)}
                  </p>
                ) : null}
                {rescheduleTargetId === jp.id ? (
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      type="date"
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      disabled={isRescheduling}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={!rescheduleDate || isRescheduling}
                      onClick={() => void handleReschedule(jp.id)}
                    >
                      Move
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {(pattern.level === 'watch' || pattern.level === 'high') ? (
        <div className="space-y-2 border-t border-[#e6e2da] pt-3">
          <p className="text-xs font-semibold text-[#1c1b19]">
            Dismiss or override warning (note required)
          </p>
          <div className="flex items-center gap-2">
            <Input
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder="e.g. Paid cash yesterday, not yet entered"
              disabled={isSavingOverride}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!overrideNote.trim() || isSavingOverride}
              onClick={() => void handleSaveOverride()}
            >
              Save
            </Button>
          </div>
        </div>
      ) : null}

      {overrides.length > 0 ? (
        <div className="space-y-1.5 border-t border-[#e6e2da] pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#76726b]">
            Override History
          </p>
          {overrides.slice(0, 4).map((ov) => (
            <div
              key={ov.id}
              className="rounded-[8px] bg-[#faf9f6] px-2.5 py-1.5 text-xs text-[#4f4c47]"
            >
              <span className="font-semibold text-[#1c1b19]">
                [{ov.riskLevelAtTime}]
              </span>{' '}
              {ov.note}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
