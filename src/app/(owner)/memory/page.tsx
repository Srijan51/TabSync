'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Brain,
  CheckCircle2,
  Pencil,
  RefreshCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type {
  CustomerMemoryEntryDto,
  CustomerSummaryDto,
  MemoryInspectorResponse,
  RetrySyncResponse,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { CorrectMemorySheet } from '../../_components/global/CorrectMemorySheet';
import { DestructiveConfirmDialog } from '../../_components/global/DestructiveConfirmDialog';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { StillLearningIndicator } from '../../_components/global/StillLearningIndicator';
import { useToast } from '../../_components/global/ToastProvider';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Skeleton } from '../../_components/ui/skeleton';

export default function MemoryInspectorPage() {
  const { showToast } = useToast();
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerOptions, setCustomerOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [data, setData] = useState<MemoryInspectorResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);

  const [isRetryingSync, setIsRetryingSync] = useState(false);
  const [correctTarget, setCorrectTarget] =
    useState<CustomerMemoryEntryDto | null>(null);
  const [forgetTarget, setForgetTarget] =
    useState<CustomerMemoryEntryDto | null>(null);
  const [isForgetting, setIsForgetting] = useState(false);

  const loadMemory = useCallback(
    async (filterCustomerId: string) => {
      if (!data) {
        setIsLoading(true);
      }
      setErrorState(null);
      try {
        const qs = filterCustomerId
          ? `?customerId=${encodeURIComponent(filterCustomerId)}`
          : '';
        const res = await apiRequest<MemoryInspectorResponse>(
          `/api/owner/memory${qs}`,
        );
        setData(res);
        if (!filterCustomerId) {
          setCustomerOptions(
            res.entries.map((e) => ({ id: e.customerId, name: e.customerName })),
          );
        }
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Could not load shop memory right now.';
        const requestId =
          err instanceof ApiClientError ? err.requestId : undefined;
        if (data) {
          showToast({
            title: 'Could not refresh memory',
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
    },
    [data, showToast],
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [memRes, custRes] = await Promise.all([
          apiRequest<MemoryInspectorResponse>(
            selectedCustomerId
              ? `/api/owner/memory?customerId=${encodeURIComponent(selectedCustomerId)}`
              : '/api/owner/memory',
          ),
          apiRequest<{ ok: true; customers: CustomerSummaryDto[] }>(
            '/api/owner/customers',
          ).catch(() => null),
        ]);
        if (!active) {
          return;
        }
        setData(memRes);
        setErrorState(null);
        if (custRes) {
          setCustomerOptions(
            custRes.customers.map((c) => ({ id: c.id, name: c.name })),
          );
        } else {
          setCustomerOptions(
            memRes.entries.map((e) => ({
              id: e.customerId,
              name: e.customerName,
            })),
          );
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
            message: 'Could not load shop memory right now.',
          });
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [selectedCustomerId]);

  const handleRetrySync = async () => {
    if (isRetryingSync) {
      return;
    }
    setIsRetryingSync(true);
    try {
      const res = await apiRequest<RetrySyncResponse>(
        '/api/owner/memory/retry-sync',
        { method: 'POST' },
      );
      showToast({
        title:
          res.syncedCount > 0
            ? `Synced ${res.syncedCount} memory updates`
            : 'No pending updates synced',
        description:
          res.remainingCount > 0
            ? `${res.remainingCount} still waiting in queue.`
            : 'All queued updates are synced.',
        requestId: res.requestId,
        variant: res.remainingCount === 0 ? 'success' : 'default',
      });
      await loadMemory(selectedCustomerId);
    } catch (err) {
      showToast({
        title: 'Retry sync failed',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsRetryingSync(false);
    }
  };

  const handleForgetCustomer = async () => {
    if (!forgetTarget || isForgetting) {
      return;
    }
    setIsForgetting(true);
    try {
      const res = await apiRequest<{ ok: true; requestId: string }>(
        `/api/owner/memory/${forgetTarget.customerId}`,
        {
          method: 'DELETE',
          body: JSON.stringify({ confirmed: true }),
        },
      );
      showToast({
        title: `Memory cleared for ${forgetTarget.customerName}`,
        description: 'All learned habits and notes for this customer were removed.',
        requestId: res.requestId,
        variant: 'success',
      });
      setForgetTarget(null);
      await loadMemory(selectedCustomerId);
    } catch (err) {
      showToast({
        title: 'Could not forget customer memory',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId:
          err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
        variant: 'error',
      });
    } finally {
      setIsForgetting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
            What TabSync Remembers
          </h1>
          <p className="text-sm text-stone-600">
            Each regular has strictly isolated memory inside Geniffy.
          </p>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="memory-customer-filter" className="sr-only">
            Filter by customer
          </label>
          <select
            id="memory-customer-filter"
            value={selectedCustomerId}
            onChange={(e) => {
              setIsLoading(true);
              setSelectedCustomerId(e.target.value);
            }}
            className="min-h-[48px] w-full rounded-lg border border-[#E5E0D8] bg-white px-3.5 text-base font-medium text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
          >
            <option value="">All Regular Customers</option>
            {customerOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* MemorySyncStatusCard */}
      {data ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[#E5E0D8] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                data.memoryOnline
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {data.memoryOnline ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-base font-semibold text-stone-900">
                Geniffy Memory:{' '}
                <span
                  className={
                    data.memoryOnline ? 'text-emerald-700' : 'text-amber-800'
                  }
                >
                  {data.memoryOnline ? 'Online' : 'Offline Fallback'}
                </span>
              </p>
              <p className="text-sm text-stone-600">
                {data.pendingSyncCount === 0
                  ? 'All customer updates are synced.'
                  : `${data.pendingSyncCount} ${data.pendingSyncCount === 1 ? 'update' : 'updates'} queued for sync.`}
              </p>
            </div>
          </div>

          {data.pendingSyncCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              disabled={isRetryingSync}
              onClick={() => void handleRetrySync()}
              className="w-full sm:w-auto"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRetryingSync ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRetryingSync ? 'Syncing…' : 'Retry Sync'}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white p-4"
            >
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      ) : errorState ? (
        <SafeErrorCard
          message={errorState.message}
          requestId={errorState.requestId}
          onRetry={() => void loadMemory(selectedCustomerId)}
        />
      ) : !data || data.entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E5E0D8] bg-white p-6 text-center shadow-sm">
          <Brain className="mx-auto mb-2 h-7 w-7 text-stone-400" aria-hidden="true" />
          <p className="text-base font-semibold text-stone-800">
            TabSync hasn&apos;t learned anything about this customer yet.
          </p>
          <p className="mt-1 text-sm text-stone-600">
            Add a quick note or confirm an order from their khata page.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.entries.map((entry) => (
            <div
              key={entry.customerId}
              className="flex flex-col justify-between space-y-4 rounded-xl border border-[#E5E0D8] bg-white p-4 shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link
                      href={`/customers/${entry.customerId}`}
                      className="text-base font-bold text-stone-900 underline-offset-2 hover:text-blue-900 hover:underline"
                    >
                      {entry.customerName}
                    </Link>
                    <p className="font-mono text-xs text-stone-400">
                      {entry.geniffySpaceId}
                    </p>
                  </div>
                  <StillLearningIndicator
                    memoryLearningUntil={entry.memoryLearningUntil}
                    forceActive={entry.learningInProgress}
                  />
                </div>

                {entry.contextSummary ? (
                  <p className="whitespace-pre-line rounded-lg border border-[#E5E0D8] bg-[#FAF8F5] p-3 text-sm leading-relaxed text-stone-800">
                    {entry.contextSummary}
                  </p>
                ) : (
                  <p className="rounded-lg border border-dashed border-[#E5E0D8] bg-[#FAF8F5] p-3 text-sm text-stone-500">
                    TabSync hasn&apos;t learned anything about this customer yet. Add a quick note or confirm an order.
                  </p>
                )}

                {entry.sources.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {entry.sources.map((src, idx) => (
                      <Badge key={`${src}-${idx}`} variant="neutral">
                        {src}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-[#E5E0D8] pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCorrectTarget(entry)}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  <span>Correct</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForgetTarget(entry)}
                  className="text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Forget</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {correctTarget ? (
        <CorrectMemorySheet
          open={Boolean(correctTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setCorrectTarget(null);
            }
          }}
          customerId={correctTarget.customerId}
          customerName={correctTarget.customerName}
          onCorrected={() => {
            setCorrectTarget(null);
            void loadMemory(selectedCustomerId);
          }}
        />
      ) : null}

      <DestructiveConfirmDialog
        open={Boolean(forgetTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setForgetTarget(null);
          }
        }}
        title={`Forget ${forgetTarget?.customerName ?? 'customer'}?`}
        description="This permanently erases all stored ordering habits and notes for this customer from Geniffy memory. Ledger balances and past bills in your khata remain untouched."
        confirmLabel="Forget Memory"
        cancelLabel="Keep Memory"
        isPending={isForgetting}
        onConfirm={handleForgetCustomer}
      />
    </div>
  );
}
