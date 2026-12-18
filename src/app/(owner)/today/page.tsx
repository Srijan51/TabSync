'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  IndianRupee,
  MessageSquareText,
  PackageCheck,
  Truck,
} from 'lucide-react';
import type {
  TodayCollectionDto,
  TodayDashboardResponse,
  TodayDeliveryDto,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { useToast } from '../../_components/global/ToastProvider';
import { MoneyDisplay } from '../../_components/ledger/MoneyDisplay';
import { RecordPaymentSheet } from '../../_components/ledger/RecordPaymentSheet';
import { ReminderDraftSheet } from '../../_components/ledger/ReminderDraftSheet';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Skeleton } from '../../_components/ui/skeleton';

export default function TodayDashboardPage() {
  const { showToast } = useToast();
  const [data, setData] = useState<TodayDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);
  const [deliveringIds, setDeliveringIds] = useState<Set<string>>(new Set());

  const [paymentTarget, setPaymentTarget] =
    useState<TodayCollectionDto | null>(null);
  const [reminderTarget, setReminderTarget] =
    useState<TodayCollectionDto | null>(null);

  const loadToday = useCallback(async () => {
    if (!data) {
      setIsLoading(true);
    }
    setErrorState(null);
    try {
      const res = await apiRequest<TodayDashboardResponse>('/api/owner/today');
      setData(res);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message || "Couldn't load today's list."
          : "Couldn't load today's list.";
      const requestId =
        err instanceof ApiClientError ? err.requestId : undefined;
      if (data) {
        showToast({
          title: 'Could not refresh list',
          description: message,
          requestId: requestId ?? undefined,
          variant: 'error',
        });
      } else {
        setErrorState({ message, requestId });
      }
    } finally {
      setIsLoading(false);
    }
  }, [data, showToast]);

  useEffect(() => {
    let active = true;
    const initLoad = async () => {
      try {
        const res = await apiRequest<TodayDashboardResponse>('/api/owner/today');
        if (active) {
          setData(res);
          setErrorState(null);
        }
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiClientError) {
          setErrorState({
            message: err.message || "Couldn't load today's list.",
            requestId: err.requestId,
          });
        } else {
          setErrorState({
            message: "Couldn't load today's list.",
          });
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void initLoad();
    return () => {
      active = false;
    };
  }, []);

  const handleMarkDelivered = async (delivery: TodayDeliveryDto) => {
    if (deliveringIds.has(delivery.orderId)) {
      return;
    }

    setDeliveringIds((prev) => new Set(prev).add(delivery.orderId));
    try {
      await apiRequest(`/api/owner/orders/${delivery.orderId}/deliver`, {
        method: 'PATCH',
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              deliveries: prev.deliveries.filter(
                (d) => d.orderId !== delivery.orderId,
              ),
            }
          : prev,
      );
      showToast({
        title: `Delivered to ${delivery.customerName}`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not mark delivered',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId: err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
        variant: 'error',
      });
    } finally {
      setDeliveringIds((prev) => {
        const next = new Set(prev);
        next.delete(delivery.orderId);
        return next;
      });
    }
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <section className="space-y-3 lg:col-span-5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </section>
        <section className="space-y-3 lg:col-span-7">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </section>
      </div>
    );
  }

  if (errorState || !data) {
    return (
      <SafeErrorCard
        message={errorState?.message ?? "Couldn't load today's list."}
        requestId={errorState?.requestId}
        onRetry={() => void loadToday()}
      />
    );
  }

  const totalCollections =
    data.collections.overduePromises.length +
    data.collections.dueTodayPromises.length +
    data.collections.otherDues.length;

  const renderCollectionGroup = (
    title: string,
    items: TodayCollectionDto[],
    tone: 'overdue' | 'today' | 'other',
  ) => {
    if (items.length === 0) {
      return null;
    }

    return (
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          {tone === 'overdue' ? (
            <AlertCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
          ) : tone === 'today' ? (
            <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
          ) : null}
          <h3
            className={`text-sm font-bold uppercase tracking-wide ${
              tone === 'overdue'
                ? 'text-red-700'
                : tone === 'today'
                  ? 'text-amber-800'
                  : 'text-stone-600'
            }`}
          >
            {title} ({items.length})
          </h3>
        </div>

        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.customerId}
              className={`rounded-xl border bg-white p-4 shadow-sm ${
                tone === 'overdue'
                  ? 'border-red-200'
                  : tone === 'today'
                    ? 'border-amber-200'
                    : 'border-[#E5E0D8]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/customers/${item.customerId}`}
                    className="block truncate text-base font-bold text-stone-900 underline-offset-2 hover:text-blue-900 hover:underline"
                  >
                    {item.customerName}
                  </Link>
                  <p className="text-sm text-stone-600 tabular-nums">
                    {item.customerPhone}
                  </p>
                  {item.promisedDate ? (
                    <div className="mt-1.5">
                      <Badge
                        variant={tone === 'overdue' ? 'due' : 'warning'}
                      >
                        {tone === 'overdue'
                          ? `Overdue promise: ${item.promisedDate}`
                          : `Promised: ${item.promisedDate}`}
                      </Badge>
                    </div>
                  ) : null}
                </div>
                <MoneyDisplay paise={item.balancePaise} size="md" />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPaymentTarget(item)}
                >
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                  <span>Record Payment</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReminderTarget(item)}
                >
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                  <span>Remind</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
          Today&apos;s Checklist
        </h1>
        <Badge variant="neutral">
          {data.deliveries.length} deliveries · {totalCollections} dues
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Section 1: Deliveries */}
        <section className="space-y-3 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-blue-900" aria-hidden="true" />
            <h2 className="text-base font-semibold uppercase tracking-wide text-stone-600">
              Deliveries to Make
            </h2>
          </div>

          {data.deliveries.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-900">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
              <p className="text-base font-semibold">
                All deliveries done for today
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {data.deliveries.map((delivery) => {
                const isDelivering = deliveringIds.has(delivery.orderId);
                return (
                  <div
                    key={delivery.orderId}
                    className="rounded-xl border border-[#E5E0D8] bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/customers/${delivery.customerId}`}
                          className="block truncate text-base font-bold text-stone-900 underline-offset-2 hover:text-blue-900 hover:underline"
                        >
                          {delivery.customerName}
                        </Link>
                        <p className="mt-1 text-sm leading-relaxed text-stone-700">
                          {delivery.items
                            .map((i) => `${i.quantity} ${i.unit} ${i.itemName}`)
                            .join(', ')}
                        </p>
                      </div>
                      <MoneyDisplay
                        paise={delivery.totalPaise}
                        mode="neutral"
                        size="md"
                        showLabel={false}
                      />
                    </div>

                    <div className="mt-3">
                      <Button
                        type="button"
                        disabled={isDelivering}
                        onClick={() => void handleMarkDelivered(delivery)}
                        className="w-full"
                      >
                        <PackageCheck className="h-5 w-5" aria-hidden="true" />
                        <span>
                          {isDelivering ? 'Marking Delivered…' : 'Mark Delivered'}
                        </span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Collections */}
        <section className="space-y-4 lg:col-span-7">
          <h2 className="text-base font-semibold uppercase tracking-wide text-stone-600">
            Payments to Collect
          </h2>

          {totalCollections === 0 ? (
            <div className="rounded-xl border border-[#E5E0D8] bg-white p-4 text-center text-stone-600">
              <p className="text-base font-medium">No pending dues right now.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {renderCollectionGroup(
                'Overdue Promises',
                data.collections.overduePromises,
                'overdue',
              )}
              {renderCollectionGroup(
                'Due Today',
                data.collections.dueTodayPromises,
                'today',
              )}
              {renderCollectionGroup(
                'Other Dues',
                data.collections.otherDues,
                'other',
              )}
            </div>
          )}
        </section>
      </div>

      {paymentTarget ? (
        <RecordPaymentSheet
          open={Boolean(paymentTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setPaymentTarget(null);
            }
          }}
          customerId={paymentTarget.customerId}
          customerName={paymentTarget.customerName}
          currentBalancePaise={paymentTarget.balancePaise}
          onRecorded={() => {
            setPaymentTarget(null);
            void loadToday();
          }}
        />
      ) : null}

      {reminderTarget ? (
        <ReminderDraftSheet
          open={Boolean(reminderTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setReminderTarget(null);
            }
          }}
          customerId={reminderTarget.customerId}
          customerName={reminderTarget.customerName}
          defaultLanguage={reminderTarget.preferredLanguage}
        />
      ) : null}
    </div>
  );
}
