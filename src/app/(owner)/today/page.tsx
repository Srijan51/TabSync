'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  IndianRupee,
  MessageSquareText,
  PackageCheck,
} from 'lucide-react';
import type {
  TodayCollectionDto,
  TodayDashboardResponse,
  TodayDeliveryDto,
  TodayPendingApprovalDto,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { useToast } from '../../_components/global/ToastProvider';
import {
  formatPaiseToRupees,
  MoneyDisplay,
} from '../../_components/ledger/MoneyDisplay';
import { RecordPaymentSheet } from '../../_components/ledger/RecordPaymentSheet';
import { ReminderDraftSheet } from '../../_components/ledger/ReminderDraftSheet';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../_components/ui/alert-dialog';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';
import { Skeleton } from '../../_components/ui/skeleton';
import SmoothTab, { type SwipeTabItem } from '../../_components/ui/SmoothTab';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'CU';
}

export default function TodayDashboardPage() {
  const { showToast } = useToast();
  const [data, setData] = useState<TodayDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);

  const [deliveringIds, setDeliveringIds] = useState<Set<string>>(new Set());
  const [paymentTarget, setPaymentTarget] = useState<TodayCollectionDto | null>(null);
  const [reminderTarget, setReminderTarget] = useState<TodayCollectionDto | null>(null);
  const [approvalTarget, setApprovalTarget] =
    useState<TodayPendingApprovalDto | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [isApproving, setIsApproving] = useState(false);

  const loadToday = useCallback(async () => {
    setIsLoading(true);
    setErrorState(null);
    try {
      const res = await apiRequest<TodayDashboardResponse>('/api/owner/today');
      setData(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorState({
          message: err.message,
          requestId: err.requestId,
        });
      } else {
        setErrorState({
          message: "Couldn't load today's list. Please try again.",
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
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
            message: err.message,
            requestId: err.requestId,
          });
        } else {
          setErrorState({
            message: "Couldn't load today's list. Please try again.",
          });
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
  }, []);

  const handleMarkDelivered = async (delivery: TodayDeliveryDto) => {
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
        title: `Marked delivered for ${delivery.customerName}`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not mark delivered',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId:
          err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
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
      <div className="space-y-8">
        <div className="mx-auto max-w-2xl space-y-2.5 text-center">
          <Skeleton className="mx-auto h-10 w-72" />
          <Skeleton className="mx-auto h-5 w-96 max-w-full" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="order-2 lg:order-1 lg:col-span-7">
            <Skeleton className="h-80 w-full" />
          </div>
          <div className="order-1 lg:order-2 lg:col-span-5">
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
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

  const allCollections: Array<{
    item: TodayCollectionDto;
    tone: 'overdue' | 'today' | 'other';
  }> = [
    ...data.collections.overduePromises.map((item) => ({
      item,
      tone: 'overdue' as const,
    })),
    ...data.collections.dueTodayPromises.map((item) => ({
      item,
      tone: 'today' as const,
    })),
    ...data.collections.otherDues.map((item) => ({
      item,
      tone: 'other' as const,
    })),
  ];

  const totalPendingDuesPaise = allCollections.reduce(
    (sum, entry) => sum + entry.item.balancePaise,
    0,
  );
  const totalDeliveriesPaise = data.deliveries.reduce(
    (sum, d) => sum + d.totalPaise,
    0,
  );
  const overdueCount = data.collections.overduePromises.length;

  const renderDeliveryRows = () =>
    data.deliveries.map((delivery) => {
      const isDelivering = deliveringIds.has(delivery.orderId);
      return (
        <div
          key={`del-${delivery.orderId}`}
          className="flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-[#faf9f6] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f5f0] text-xs font-bold text-[#1c1b19]">
              {getInitials(delivery.customerName)}
            </div>
            <div className="min-w-0 flex-1">
              <Link
                href={`/customers/${delivery.customerId}`}
                className="block truncate text-[15px] font-semibold text-[#1c1b19] hover:underline"
              >
                {delivery.customerName}
              </Link>
              <p className="mt-0.5 text-sm text-[#4f4c47]">
                {delivery.items
                  .map((i) => `${i.quantity} ${i.unit} ${i.itemName}`)
                  .join(', ')}
              </p>
              <p className="mt-1 text-xs text-[#76726b]">
                Delivery queued · {delivery.items.length}{' '}
                {delivery.items.length === 1 ? 'item' : 'items'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pl-12 sm:flex-col sm:items-end sm:gap-2 sm:pl-0">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-bold text-[#1c1b19] tabular-nums">
                {formatPaiseToRupees(delivery.totalPaise)}
              </span>
              <Badge variant="warning">DELIVERY</Badge>
            </div>
            <button
              type="button"
              disabled={isDelivering}
              onClick={() => void handleMarkDelivered(delivery)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#1b6354] transition-colors hover:underline disabled:opacity-50"
            >
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isDelivering ? 'Delivering…' : 'Mark Delivered'}
              </span>
            </button>
          </div>
        </div>
      );
    });

  const renderCollectionRows = () =>
    allCollections.map(({ item, tone }) => (
      <div
        key={`col-${item.customerId}`}
        className="flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-[#faf9f6] sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f5f0] text-xs font-bold text-[#1c1b19]">
            {getInitials(item.customerName)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/customers/${item.customerId}`}
                className="truncate text-[15px] font-semibold text-[#1c1b19] hover:underline"
              >
                {item.customerName}
              </Link>
              {item.showRiskLabel &&
              (item.riskLevel === 'high' || item.riskLevel === 'watch') ? (
                <Badge
                  variant={item.riskLevel === 'high' ? 'due' : 'warning'}
                  title={item.riskReasons.join(' • ')}
                >
                  {item.riskLevel === 'high' ? 'High risk' : 'Watch'}
                </Badge>
              ) : null}
            </div>
            {item.latestOrder ? (
              <p className="mt-0.5 text-sm font-medium text-[#4f4c47]">
                Latest order:{' '}
                {item.latestOrder.items
                  .map((orderItem) =>
                    `${orderItem.quantity} ${orderItem.unit} ${orderItem.itemName}`,
                  )
                  .join(', ')}
                {' · '}
                {formatPaiseToRupees(item.latestOrder.totalPaise)}
                {item.latestOrder.status === 'needs_owner_approval'
                  ? ' · Needs approval'
                  : ''}
              </p>
            ) : null}
            <p className="mt-1 text-sm text-[#76726b] tabular-nums">
              {item.customerPhone}
            </p>
            <p className="mt-1 text-xs text-[#76726b]">
              {item.promisedDate
                ? tone === 'overdue'
                  ? `Overdue promise: ${item.promisedDate}`
                  : `Promised for ${item.promisedDate}`
                : 'Pending ledger due'}
              {item.showRiskLabel && item.riskReasons[0]
                ? ` · ${item.riskReasons[0]}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pl-12 sm:flex-col sm:items-end sm:gap-2 sm:pl-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-bold text-[#1c1b19] tabular-nums">
              {formatPaiseToRupees(item.balancePaise)}
            </span>
            <Badge
              variant={
                tone === 'overdue'
                  ? 'due'
                  : tone === 'today'
                    ? 'warning'
                    : 'default'
              }
            >
              {tone === 'overdue'
                ? 'OVERDUE'
                : tone === 'today'
                  ? 'DUE TODAY'
                  : 'DUE'}
            </Badge>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaymentTarget(item)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#1b6354] transition-colors hover:underline"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Record Pay</span>
            </button>
            <button
              type="button"
              onClick={() => setReminderTarget(item)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#7d5714] transition-colors hover:underline"
            >
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remind</span>
            </button>
          </div>
        </div>
      </div>
    ));

  const renderEmptyPanel = (title: string) => (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <CheckCircle2 className="h-7 w-7 text-[#1b6354]" aria-hidden="true" />
      <p className="text-base font-semibold text-[#1c1b19]">{title}</p>
      <p className="text-sm text-[#76726b]">
        Everything in your daily checklist is up to date.
      </p>
    </div>
  );

  const feedTabs: SwipeTabItem[] = [
    {
      id: 'all',
      title: `All (${data.deliveries.length + allCollections.length})`,
      content:
        data.deliveries.length + allCollections.length === 0 ? (
          renderEmptyPanel('Nothing pending today')
        ) : (
          <div className="divide-y divide-[#e6e2da]">
            {renderDeliveryRows()}
            {renderCollectionRows()}
          </div>
        ),
    },
    {
      id: 'deliveries',
      title: `Deliveries (${data.deliveries.length})`,
      content:
        data.deliveries.length === 0 ? (
          renderEmptyPanel('All deliveries done for today')
        ) : (
          <div className="divide-y divide-[#e6e2da]">{renderDeliveryRows()}</div>
        ),
    },
    {
      id: 'collections',
      title: `Dues (${allCollections.length})`,
      content:
        allCollections.length === 0 ? (
          renderEmptyPanel('No pending dues right now')
        ) : (
          <div className="divide-y divide-[#e6e2da]">{renderCollectionRows()}</div>
        ),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Compact Centered Editorial Headline */}
      <section className="mx-auto max-w-2xl text-center">
        <h1 className="text-3xl font-extrabold tracking-[-0.03em] text-[#1c1b19] sm:text-4xl">
          Daily Ledger &amp; Collections
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#4f4c47] sm:text-base">
          Review active deliveries, follow up on promised dues, and keep every
          neighbourhood balance transparent.
        </p>
      </section>

      {/* Mobile: Pending Amount First (order-1), Today's Ledger Second (order-2); Desktop: Ledger Left, Balance Right */}
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Today's Ledger Feed (order-2 on mobile, left 7 cols on desktop) */}
        <div className="order-2 lg:order-1 lg:col-span-7">
          <SmoothTab
            items={feedTabs}
            defaultTabId="all"
            label="Daily ledger filter"
            panelClassName="p-0"
            headerAction={
              <Link
                href="/customers"
                className="text-xs font-semibold text-[#1c1b19] hover:underline sm:text-sm"
              >
                Open Full Ledger →
              </Link>
            }
          />
        </div>

        {/* Total Pending Summary (order-1 on mobile BEFORE ledger, right 5 cols on desktop above the fold) */}
        <div className="order-1 space-y-5 lg:order-2 lg:col-span-5">
          <div className="relative z-10 rounded-[16px] border border-[#e6e2da] bg-white p-6 shadow-[0_18px_40px_-12px_rgba(28,27,25,0.08)]">
            <div className="divide-y divide-[#e6e2da]">
              <div className="pb-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#76726b]">
                  <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Total Pending Dues</span>
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <MoneyDisplay
                    paise={totalPendingDuesPaise}
                    mode="neutral"
                    size="hero"
                  />
                  <span className="text-sm font-normal text-[#76726b]">INR</span>
                </div>
              </div>

              <div className="py-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#76726b]">
                  Queued Deliveries Value
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <MoneyDisplay
                    paise={totalDeliveriesPaise}
                    mode="neutral"
                    size="md"
                  />
                  <span className="text-sm font-normal text-[#76726b]">
                    ({data.deliveries.length}{' '}
                    {data.deliveries.length === 1 ? 'order' : 'orders'})
                  </span>
                </div>
              </div>

              <div className="pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#76726b]">
                  Overdue Payment Promises
                </p>
                <p className="mt-1 text-xl font-bold tracking-[-0.025em] text-[#1c1b19] tabular-nums">
                  {overdueCount}{' '}
                  <span className="text-sm font-normal text-[#76726b]">
                    {overdueCount === 1 ? 'customer' : 'customers'}
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[#e6e2da] pt-4">
              <Button asChild size="sm" className="flex-1">
                <Link href="/customers">View All Customers</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/catalog">Catalogue</Link>
              </Button>
            </div>
          </div>

          {/* Watercolor Inspector Illustration tucked cleanly below summary card on desktop */}
          <div className="hidden justify-center lg:flex">
            <Image
              src="/illustrations/ledger-inspector.jpg"
              alt=""
              width={400}
              height={400}
              loading="eager"
              className="h-44 w-auto select-none mix-blend-multiply"
            />
          </div>
        </div>
      </section>

      {/* Stats Summary Band */}
      <section className="px-6 py-10 text-center sm:px-12 sm:py-12">
        <h2 className="text-xl font-bold tracking-[-0.025em] text-[#1c1b19] sm:text-2xl">
          Today&apos;s Ledger, By the Numbers
        </h2>
        <div className="mx-auto mt-8 grid max-w-3xl grid-cols-1 gap-8 sm:grid-cols-3">
          <div>
            <p className="text-3xl font-extrabold tracking-[-0.025em] text-[#1c1b19] tabular-nums sm:text-4xl">
              {allCollections.length}
            </p>
            <p className="mt-1 text-sm font-medium text-[#4f4c47]">
              Open Balances
            </p>
          </div>
          <div>
            <p className="text-3xl font-extrabold tracking-[-0.025em] text-[#1c1b19] tabular-nums sm:text-4xl">
              {data.deliveries.length}
            </p>
            <p className="mt-1 text-sm font-medium text-[#4f4c47]">
              Deliveries Queued
            </p>
          </div>
          <div>
            <p className="text-3xl font-extrabold tracking-[-0.025em] text-[#1c1b19] tabular-nums sm:text-4xl">
              {formatPaiseToRupees(totalPendingDuesPaise)}
            </p>
            <p className="mt-1 text-sm font-medium text-[#4f4c47]">
              Total Receivables
            </p>
          </div>
        </div>
      </section>

      {data.pendingApprovals && data.pendingApprovals.length > 0 ? (
        <section className="mx-auto mb-6 max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-[12px] border border-[#b87314]/30 bg-[#fef8ec]">
            <div className="flex items-center justify-between border-b border-[#b87314]/20 px-6 py-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-[#b87314]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#1c1b19]">
                  Orders Needing Your Approval ({data.pendingApprovals.length})
                </h2>
              </div>
            </div>
            <div className="divide-y divide-[#b87314]/15 bg-white">
              {data.pendingApprovals.map((app) => (
                <div
                  key={app.orderId}
                  className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/customers/${app.customerId}`}
                        className="text-[15px] font-semibold text-[#1c1b19] hover:underline"
                      >
                        {app.customerName}
                      </Link>
                      <Badge
                        variant={
                          app.paymentPattern.level === 'high' ? 'due' : 'warning'
                        }
                      >
                        {app.paymentPattern.level === 'high' ? 'High' : 'Watch'}
                      </Badge>
                    </div>
                    <p className="text-sm text-[#4f4c47]">
                      {app.paymentPattern.warningSummary ??
                        `Owes ${formatPaiseToRupees(app.balancePaise)}`}
                    </p>
                    <p className="text-xs text-[#76726b]">
                      New order: {formatPaiseToRupees(app.totalPaise)} (
                      {app.items.map((i) => `${i.quantity} ${i.unit} ${i.itemName}`).join(', ')})
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setApprovalNote('');
                      setApprovalTarget(app);
                    }}
                  >
                    Review &amp; Approve
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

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

      {approvalTarget ? (
        <AlertDialog
          open={Boolean(approvalTarget)}
          onOpenChange={(open) => {
            if (!open && !isApproving) {
              setApprovalTarget(null);
            }
          }}
        >
          <AlertDialogContent className="max-w-lg space-y-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Confirm order?</AlertDialogTitle>
              <AlertDialogDescription>
                {approvalTarget.paymentPattern.warningSummary ??
                  `${approvalTarget.customerName} owes ${formatPaiseToRupees(approvalTarget.balancePaise)}.`}{' '}
                Approve this order anyway?
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-2 rounded-[12px] border border-[#e6e2da] bg-[#faf9f6] p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-[#76726b]">New order total</span>
                <span className="font-semibold tabular-nums">
                  {formatPaiseToRupees(approvalTarget.totalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#76726b]">Current due</span>
                <span className="font-semibold tabular-nums">
                  {formatPaiseToRupees(approvalTarget.balancePaise)}
                </span>
              </div>
              {approvalTarget.paymentPattern.reasons.length > 0 ? (
                <ul className="list-disc pl-4 pt-1 text-xs text-[#45556c]">
                  {approvalTarget.paymentPattern.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : null}
            </div>

            <Input
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              aria-label="Required approval note"
              placeholder="Required approval note (e.g. paid cash yesterday, not yet entered)"
              disabled={isApproving}
            />

            <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={isApproving}
                onClick={async () => {
                  setIsApproving(true);
                  try {
                    await apiRequest(
                      `/api/owner/orders/${approvalTarget.orderId}/cancel`,
                      {
                        method: 'POST',
                        body: JSON.stringify({
                          reason:
                            approvalNote.trim() ||
                            'Declined due to overdue payment promises',
                          confirmed: true,
                        }),
                      },
                    );
                    showToast({
                      title: 'Order declined',
                      variant: 'default',
                    });
                    setApprovalTarget(null);
                    void loadToday();
                  } catch (err) {
                    showToast({
                      title: 'Could not decline order',
                      description:
                        err instanceof ApiClientError
                          ? err.message
                          : 'Please try again.',
                      variant: 'error',
                    });
                  } finally {
                    setIsApproving(false);
                  }
                }}
              >
                Decline
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isApproving}
                onClick={() => {
                  const target = approvalTarget;
                  setApprovalTarget(null);
                  setReminderTarget({
                    customerId: target.customerId,
                    customerName: target.customerName,
                    customerPhone: target.customerPhone,
                    latestOrder: null,
                    balancePaise: target.balancePaise,
                    preferredLanguage: target.preferredLanguage,
                    promiseId: null,
                    promisedAmountPaise: null,
                    promisedDate: null,
                    riskLevel: target.paymentPattern.level,
                    showRiskLabel: target.paymentPattern.showLabel,
                    riskReasons: target.paymentPattern.reasons,
                  });
                }}
              >
                Ask for part-payment
              </Button>
              <Button
                type="button"
                disabled={isApproving || !approvalNote.trim()}
                onClick={async () => {
                  setIsApproving(true);
                  try {
                    await apiRequest(
                      `/api/orders/${approvalTarget.orderId}/confirm`,
                      {
                        method: 'POST',
                        body: JSON.stringify({
                          overrideNote: approvalNote.trim(),
                        }),
                      },
                    );
                    showToast({
                      title: `Approved order for ${approvalTarget.customerName}`,
                      variant: 'success',
                    });
                    setApprovalTarget(null);
                    void loadToday();
                  } catch (err) {
                    showToast({
                      title: 'Could not approve order',
                      description:
                        err instanceof ApiClientError
                          ? err.message
                          : 'Please try again.',
                      variant: 'error',
                    });
                  } finally {
                    setIsApproving(false);
                  }
                }}
              >
                {isApproving ? 'Approving…' : 'Approve'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  );
}
