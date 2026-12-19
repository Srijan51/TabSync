'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  IndianRupee,
  MessageSquareText,
  PackageCheck,
  Pencil,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  CustomerDetailResponse,
  LedgerEntryType,
  OrderDto,
  PaymentDto,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../../_components/api-client';
import { DestructiveConfirmDialog } from '../../../_components/global/DestructiveConfirmDialog';
import { SafeErrorCard } from '../../../_components/global/SafeErrorCard';
import { StillLearningIndicator } from '../../../_components/global/StillLearningIndicator';
import { useToast } from '../../../_components/global/ToastProvider';
import { CopyMagicLinkButton } from '../../../_components/ledger/CopyMagicLinkButton';
import { EditOrderSheet } from '../../../_components/ledger/EditOrderSheet';
import {
  formatPaiseToRupees,
  MoneyDisplay,
} from '../../../_components/ledger/MoneyDisplay';
import { RecordPaymentSheet } from '../../../_components/ledger/RecordPaymentSheet';
import { ReminderDraftSheet } from '../../../_components/ledger/ReminderDraftSheet';
import { SetPromiseSheet } from '../../../_components/ledger/SetPromiseSheet';
import { ShorthandOrderComposer } from '../../../_components/orders/ShorthandOrderComposer';
import { Badge } from '../../../_components/ui/badge';
import { Button } from '../../../_components/ui/button';
import { Skeleton } from '../../../_components/ui/skeleton';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../_components/ui/tabs';

const LEDGER_LABELS: Record<LedgerEntryType, string> = {
  opening_balance: 'Opening Balance (Diary)',
  order_confirmed: 'Order Confirmed',
  order_edit_delta: 'Order Edit Adjustment',
  order_cancelled: 'Order Cancelled',
  payment_received: 'Payment Received',
  payment_undone: 'Payment Undone',
};

function formatShortDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function CustomerLedgerDetailPage() {
  const params = useParams<{ customerId: string }>();
  const customerId = params?.customerId ?? '';
  const { showToast } = useToast();

  const [data, setData] = useState<CustomerDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    status?: number;
    requestId?: string | null;
  } | null>(null);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [promiseOpen, setPromiseOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [editOrderTarget, setEditOrderTarget] = useState<OrderDto | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderDto | null>(
    null,
  );
  const [undoPaymentTarget, setUndoPaymentTarget] =
    useState<PaymentDto | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [deliveringOrderId, setDeliveringOrderId] = useState<string | null>(
    null,
  );

  const loadDetail = useCallback(async () => {
    if (!customerId) {
      return;
    }
    if (!data) {
      setIsLoading(true);
    }
    setErrorState(null);
    try {
      const res = await apiRequest<CustomerDetailResponse>(
        `/api/owner/customers/${customerId}`,
      );
      setData(res);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not load customer khata.';
      const requestId =
        err instanceof ApiClientError ? err.requestId : undefined;
      if (data) {
        showToast({
          title: 'Could not refresh khata',
          description: message,
          requestId: requestId ?? undefined,
          variant: 'error',
        });
      } else {
        setErrorState({
          message,
          status: err instanceof ApiClientError ? err.status : undefined,
          requestId,
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [customerId, data, showToast]);

  useEffect(() => {
    if (!customerId) {
      return;
    }
    let active = true;
    const run = async () => {
      try {
        const res = await apiRequest<CustomerDetailResponse>(
          `/api/owner/customers/${customerId}`,
        );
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
            status: err.status,
            requestId: err.requestId,
          });
        } else {
          setErrorState({
            message: 'Could not load customer khata.',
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
  }, [customerId]);

  const handleMarkDelivered = async (orderId: string) => {
    if (deliveringOrderId) {
      return;
    }
    setDeliveringOrderId(orderId);
    try {
      await apiRequest(`/api/owner/orders/${orderId}/deliver`, {
        method: 'PATCH',
      });
      showToast({ title: 'Order marked delivered', variant: 'success' });
      await loadDetail();
    } catch (err) {
      showToast({
        title: 'Could not mark delivered',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setDeliveringOrderId(null);
    }
  };

  const handleCancelOrder = async (reason?: string) => {
    if (!cancelOrderTarget || !reason || isMutating) {
      return;
    }
    setIsMutating(true);
    try {
      await apiRequest(`/api/owner/orders/${cancelOrderTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason, confirmed: true }),
      });
      showToast({
        title: 'Order cancelled',
        description: 'Ledger balance has been updated.',
        variant: 'success',
      });
      setCancelOrderTarget(null);
      await loadDetail();
    } catch (err) {
      showToast({
        title: 'Could not cancel order',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId:
          err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
        variant: 'error',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleUndoPayment = async (reason?: string) => {
    if (!undoPaymentTarget || !reason || isMutating) {
      return;
    }
    setIsMutating(true);
    try {
      await apiRequest(`/api/owner/payments/${undoPaymentTarget.id}/undo`, {
        method: 'POST',
        body: JSON.stringify({ reason, confirmed: true }),
      });
      showToast({
        title: 'Payment undone',
        description: 'Customer balance has been restored.',
        variant: 'success',
      });
      setUndoPaymentTarget(null);
      await loadDetail();
    } catch (err) {
      showToast({
        title: 'Could not undo payment',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId:
          err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
        variant: 'error',
      });
    } finally {
      setIsMutating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  if (errorState?.status === 404) {
    return (
      <div className="space-y-4 rounded-[12px] border border-[#e2e8f0] bg-white p-8 text-center">
        <h1 className="text-2xl font-bold tracking-[-0.025em] text-[#0c2764]">
          Customer not found
        </h1>
        <p className="text-sm text-[#62748e]">
          This customer link may be incorrect or no longer exists.
        </p>
        <Button asChild variant="outline" className="w-full sm:w-auto">
          <Link href="/customers">Back to Ledger</Link>
        </Button>
      </div>
    );
  }

  if (errorState || !data) {
    return (
      <SafeErrorCard
        message={errorState?.message ?? 'Could not load customer khata.'}
        requestId={errorState?.requestId}
        onRetry={() => void loadDetail()}
      />
    );
  }

  const { customer, orders, payments, promises, ledger } = data;
  const visibleOrders = orders.filter((o) => o.status !== 'draft');
  const hasAnyActivity =
    visibleOrders.length > 0 || payments.length > 0 || promises.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/customers"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-[12px] border border-[#e2e8f0] bg-white px-3.5 text-sm font-medium text-[#0f172b] transition-colors hover:bg-[#f1f5f9]"
        >
          <ArrowLeft className="h-4 w-4 text-[#62748e]" aria-hidden="true" />
          <span>Back to Customer Ledger</span>
        </Link>
      </div>

      {/* Physical Ledger Header */}
      <section className="space-y-5 rounded-[12px] border border-[#e2e8f0] bg-white p-6 shadow-[0_10px_15px_-3px_rgba(0,0,0,0.06),0_4px_6px_-4px_rgba(0,0,0,0.05)] sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-3xl font-extrabold tracking-[-0.025em] text-[#0c2764] sm:text-4xl">
                {customer.name}
              </h1>
              <Badge variant="default" className="uppercase">
                {customer.preferredLanguage}
              </Badge>
            </div>
            <p className="text-sm text-[#62748e] tabular-nums">
              {customer.phone}
            </p>
            {customer.quickNote ? (
              <p className="pt-1 text-sm text-[#314158]">{customer.quickNote}</p>
            ) : null}
          </div>

          <div className="flex flex-col items-start gap-1 sm:items-end">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#62748e]">
              Current Balance
            </span>
            <MoneyDisplay paise={customer.balancePaise} size="hero" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e8f0] pt-4">
          <CopyMagicLinkButton
            url={customer.magicLinkUrl}
            label="Copy Customer Magic Link"
            size="sm"
            className="w-full sm:w-auto"
          />
          <StillLearningIndicator
            memoryLearningUntil={data.memoryLearningUntil}
          />
        </div>

        {/* 3 Quick Action Buttons */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <Button
            type="button"
            onClick={() => setPaymentOpen(true)}
            className="w-full"
          >
            <IndianRupee className="h-4 w-4" aria-hidden="true" />
            <span>Record Payment</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setPromiseOpen(true)}
            className="w-full"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>Set Promise</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={customer.balancePaise <= 0}
            onClick={() => setReminderOpen(true)}
            title={
              customer.balancePaise <= 0
                ? 'Disabled when pending due is zero'
                : 'Draft polite reminder'
            }
            className="w-full"
          >
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            <span>Draft Reminder</span>
          </Button>
        </div>
      </section>

      {/* Progressive Two-Column Layout on Desktop */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Owner Shorthand Entry */}
        <section className="space-y-3 lg:col-span-5">
          <h2 className="text-lg font-bold tracking-[-0.025em] text-[#0f172b]">
            Log Phone / Walk-In Order
          </h2>
          <ShorthandOrderComposer
            source="owner_shorthand"
            customerId={customer.id}
            exampleChips={[
              'same as last time',
              '2 kg atta, 1L mustard oil',
              'আগের মতোই, আর ২ কেজি আটা',
            ]}
            onOrderConfirmed={() => {
              void loadDetail();
            }}
          />
        </section>

        {/* Chronological Ledger History Tabs */}
        <section className="space-y-3 lg:col-span-7">
          <h2 className="text-lg font-bold tracking-[-0.025em] text-[#0f172b]">
            Ledger History
          </h2>

          {!hasAnyActivity && ledger.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#e2e8f0] bg-white p-8 text-center text-[#62748e]">
              <p className="text-base font-semibold text-[#0f172b]">
                No entries yet.
              </p>
              <p className="mt-1 text-sm">
                Type an order on the left or share their Magic Link.
              </p>
            </div>
          ) : (
            <Tabs defaultValue="orders" className="w-full">
              <TabsList>
                <TabsTrigger value="orders">
                  Orders ({visibleOrders.length})
                </TabsTrigger>
                <TabsTrigger value="payments">
                  Payments ({payments.length})
                </TabsTrigger>
                <TabsTrigger value="promises">
                  Promises ({promises.length})
                </TabsTrigger>
                <TabsTrigger value="ledger">
                  Ledger ({ledger.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="orders">
                {visibleOrders.length === 0 ? (
                  <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-6 text-center text-sm text-[#62748e]">
                    No orders yet. Type an order above or share their Magic Link.
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e8f0] overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_10px_15px_-3px_rgba(0,0,0,0.06),0_4px_6px_-4px_rgba(0,0,0,0.05)]">
                    {visibleOrders.map((order) => (
                      <div key={order.id} className="space-y-3 p-6">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant={
                                  order.status === 'delivered'
                                    ? 'advance'
                                    : order.status === 'cancelled'
                                      ? 'due'
                                      : 'default'
                                }
                              >
                                {order.status}
                              </Badge>
                              {order.draftedFromMemory ? (
                                <Badge variant="learning">
                                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                                  <span>From memory</span>
                                </Badge>
                              ) : null}
                              <span className="text-xs text-[#62748e]">
                                {formatShortDateTime(order.createdAt)}
                              </span>
                            </div>
                            <p className="text-sm text-[#45556c]">
                              &ldquo;{order.rawInputText}&rdquo;
                            </p>
                          </div>
                          <MoneyDisplay
                            paise={order.totalPaise}
                            mode="neutral"
                            size="md"
                            showLabel={false}
                          />
                        </div>

                        <ul className="space-y-1.5 border-t border-[#e2e8f0] pt-3 text-sm text-[#0f172b]">
                          {order.items.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>
                                {item.quantity} {item.unit} {item.itemName}
                              </span>
                              <span className="tabular-nums text-[#62748e]">
                                {formatPaiseToRupees(item.lineTotalPaise)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {order.status === 'cancelled' && order.cancellationReason ? (
                          <p className="border-l-2 border-[#991b1b] pl-3 text-xs font-medium text-[#991b1b]">
                            Cancelled: {order.cancellationReason}
                          </p>
                        ) : null}

                        {(order.status === 'confirmed' ||
                          order.status === 'delivered') ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {order.status === 'confirmed' ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={deliveringOrderId === order.id}
                                onClick={() => void handleMarkDelivered(order.id)}
                              >
                                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                                <span>
                                  {deliveringOrderId === order.id
                                    ? 'Delivering…'
                                    : 'Deliver'}
                                </span>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setEditOrderTarget(order)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => setCancelOrderTarget(order)}
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cancel</span>
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="payments">
                {payments.length === 0 ? (
                  <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-6 text-center text-sm text-[#62748e]">
                    No payments recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e8f0] overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_10px_15px_-3px_rgba(0,0,0,0.06),0_4px_6px_-4px_rgba(0,0,0,0.05)]">
                    {payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex flex-col gap-2.5 p-5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={payment.isUndone ? 'due' : 'advance'}>
                              {payment.isUndone
                                ? 'Undone'
                                : payment.method.toUpperCase()}
                            </Badge>
                            <span className="text-xs text-[#62748e]">
                              {formatShortDateTime(payment.recordedAt)}
                            </span>
                          </div>
                          {payment.note ? (
                            <p className="text-sm text-[#0f172b]">{payment.note}</p>
                          ) : null}
                          {payment.isUndone && payment.undoneReason ? (
                            <p className="text-xs font-medium text-[#991b1b]">
                              Reason: {payment.undoneReason}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <MoneyDisplay
                            paise={payment.amountPaise}
                            mode="neutral"
                            size="md"
                            showLabel={false}
                            className={payment.isUndone ? 'line-through opacity-50' : ''}
                          />
                          {!payment.isUndone ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setUndoPaymentTarget(payment)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Undo</span>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="promises">
                {promises.length === 0 ? (
                  <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-6 text-center text-sm text-[#62748e]">
                    No payment promises set yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e8f0] overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_10px_15px_-3px_rgba(0,0,0,0.06),0_4px_6px_-4px_rgba(0,0,0,0.05)]">
                    {promises.map((promise) => (
                      <div
                        key={promise.id}
                        className="flex items-center justify-between gap-3 p-5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={
                                promise.status === 'fulfilled'
                                  ? 'advance'
                                  : promise.status === 'broken'
                                    ? 'due'
                                    : 'warning'
                              }
                            >
                              {promise.status}
                            </Badge>
                            <span className="text-sm font-semibold text-[#0f172b] tabular-nums">
                              Due {promise.promisedDate}
                            </span>
                          </div>
                          {promise.note ? (
                            <p className="text-sm text-[#62748e]">{promise.note}</p>
                          ) : null}
                        </div>
                        <MoneyDisplay
                          paise={promise.promisedAmountPaise}
                          mode="neutral"
                          size="md"
                          showLabel={false}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="ledger">
                {ledger.length === 0 ? (
                  <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-6 text-center text-sm text-[#62748e]">
                    No ledger entries yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e8f0] overflow-hidden rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_10px_15px_-3px_rgba(0,0,0,0.06),0_4px_6px_-4px_rgba(0,0,0,0.05)]">
                    {ledger.map((entry) => {
                      const isDebit = entry.deltaPaise > 0;
                      return (
                        <div
                          key={entry.id}
                          className="flex items-start justify-between gap-3 p-5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#0f172b]">
                              {LEDGER_LABELS[entry.entryType]}
                            </p>
                            {entry.note ? (
                              <p className="text-xs text-[#45556c]">{entry.note}</p>
                            ) : null}
                            <p className="mt-0.5 text-xs text-[#62748e]">
                              {formatShortDateTime(entry.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-semibold tabular-nums ${
                              isDebit ? 'text-[#0f172b]' : 'text-[#065f46]'
                            }`}
                          >
                            {isDebit ? '+' : '-'}
                            {formatPaiseToRupees(entry.deltaPaise)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          )}
        </section>
      </div>

      {/* Sheets & Destructive Dialogs */}
      <RecordPaymentSheet
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        customerId={customer.id}
        customerName={customer.name}
        currentBalancePaise={customer.balancePaise}
        onRecorded={() => {
          void loadDetail();
        }}
      />

      <SetPromiseSheet
        open={promiseOpen}
        onOpenChange={setPromiseOpen}
        customerId={customer.id}
        customerName={customer.name}
        currentBalancePaise={customer.balancePaise}
        onSaved={() => {
          void loadDetail();
        }}
      />

      <ReminderDraftSheet
        open={reminderOpen}
        onOpenChange={setReminderOpen}
        customerId={customer.id}
        customerName={customer.name}
        defaultLanguage={customer.preferredLanguage}
      />

      <EditOrderSheet
        key={editOrderTarget?.id ?? 'none'}
        open={Boolean(editOrderTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setEditOrderTarget(null);
          }
        }}
        order={editOrderTarget}
        onSaved={() => {
          setEditOrderTarget(null);
          void loadDetail();
        }}
      />

      <DestructiveConfirmDialog
        open={Boolean(cancelOrderTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCancelOrderTarget(null);
          }
        }}
        title="Cancel this order?"
        description="This reverses the order total from the customer's khata balance and updates shop memory while keeping audit history."
        confirmLabel="Cancel Order"
        requireReason
        reasonLabel="Cancellation Reason"
        reasonPlaceholder="e.g., Customer asked to cancel before dispatch"
        isPending={isMutating}
        onConfirm={handleCancelOrder}
      />

      <DestructiveConfirmDialog
        open={Boolean(undoPaymentTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setUndoPaymentTarget(null);
          }
        }}
        title="Undo this payment?"
        description={
          undoPaymentTarget
            ? `This reverses the ${formatPaiseToRupees(undoPaymentTarget.amountPaise)} payment and adds it back to ${customer.name}'s balance.`
            : ''
        }
        confirmLabel="Undo Payment"
        requireReason
        reasonLabel="Reason for Undo"
        reasonPlaceholder="e.g., Logged under wrong customer"
        isPending={isMutating}
        onConfirm={handleUndoPayment}
      />
    </div>
  );
}
