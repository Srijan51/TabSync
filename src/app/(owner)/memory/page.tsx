'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Brain,
  Pencil,
  RefreshCw,
  Trash2,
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
import { Button } from '../../_components/ui/button';
import GlideSelect from '../../_components/ui/GlideSelect';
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
    <div className="space-y-8">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#1c1b19] sm:text-5xl">
          Customer Memory
        </h1>
        <p className="mt-3 text-base text-[#4f4c47]">
          Each regular has strictly isolated long-term memory inside Geniffy.
        </p>
      </div>

      {/* Filter + Geniffy Status Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {data ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#1c1b19]">
              <span
                className={`inline-flex h-2.5 w-2.5 rounded-full ${
                  data.memoryOnline ? 'bg-[#1b6354]' : 'bg-[#b33b2e]'
                }`}
              />
              <span>
                Geniffy Memory:{' '}
                <span className={data.memoryOnline ? 'text-[#1b6354]' : 'text-[#b33b2e]'}>
                  {data.memoryOnline ? 'Online' : 'Offline Fallback'}
                </span>
              </span>
              <span className="text-[#76726b]">
                ·{' '}
                {data.pendingSyncCount === 0
                  ? 'All synced'
                  : `${data.pendingSyncCount} queued`}
              </span>
            </div>

            {data.pendingSyncCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRetryingSync}
                onClick={() => void handleRetrySync()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRetryingSync ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRetryingSync ? 'Syncing…' : 'Retry Sync'}</span>
              </Button>
            ) : null}
          </div>
        ) : (
          <div />
        )}

        <div className="w-full sm:w-72">
          <GlideSelect
            options={[
              { value: '', label: 'All Regular Customers', tag: 'All' },
              ...customerOptions.map((c) => ({
                value: c.id,
                label: c.name,
                tag: 'Ledger',
              })),
            ]}
            value={selectedCustomerId}
            onChange={(nextVal) => {
              setIsLoading(true);
              setSelectedCustomerId(nextVal);
            }}
            ariaLabel="Filter memory by customer"
            showTags
            accentColor="#1c1b19"
            surfaceColor="#ffffff"
            highlightColor="#f7f5f0"
            textColor="#1c1b19"
            size="md"
            radius={12}
            placement="bottom"
            align="right"
            popDuration={180}
            glideDuration={220}
            rememberPosition
          />
        </div>
      </div>

      {isLoading ? (
        <div className="divide-y divide-[#e6e2da] overflow-hidden rounded-[16px] border border-[#e6e2da] bg-white">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2 p-6">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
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
        <div className="rounded-[16px] border border-dashed border-[#e6e2da] bg-white p-12 text-center">
          <Brain className="mx-auto mb-2 h-6 w-6 text-[#76726b]" aria-hidden="true" />
          <p className="text-base font-bold text-[#1c1b19]">
            TabSync hasn&apos;t learned anything about this customer yet.
          </p>
          <p className="mt-1 text-sm text-[#76726b]">
            Add a quick note or confirm an order from their ledger page.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#e6e2da] overflow-hidden rounded-[16px] border border-[#e6e2da] bg-white shadow-[0_14px_34px_-12px_rgba(28,27,25,0.08)]">
          {data.entries.map((entry) => {
            const parts = entry.customerName.trim().split(/\s+/);
            const initials =
              parts.length >= 2
                ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase()
                : entry.customerName.slice(0, 2).toUpperCase() || 'CU';

            return (
              <div key={entry.customerId} className="space-y-3 p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f5f0] text-xs font-bold text-[#1c1b19]">
                      {initials}
                    </div>
                    <div>
                      <Link
                        href={`/customers/${entry.customerId}`}
                        className="text-[15px] font-semibold text-[#1c1b19] underline-offset-4 hover:underline"
                      >
                        {entry.customerName}
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StillLearningIndicator
                      memoryLearningUntil={entry.memoryLearningUntil}
                      forceActive={entry.learningInProgress}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCorrectTarget(entry)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Correct</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => setForgetTarget(entry)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Forget</span>
                    </Button>
                  </div>
                </div>

                {entry.contextSummary ? (
                  <p className="whitespace-pre-line pl-12 text-sm leading-relaxed text-[#4f4c47]">
                    {entry.contextSummary}
                  </p>
                ) : (
                  <p className="pl-12 text-sm text-[#76726b]">
                    TabSync hasn&apos;t learned anything about this customer yet. Add a quick note or confirm an order.
                  </p>
                )}

                {entry.sources.length > 0 ? (
                  <p className="pl-12 text-xs text-[#76726b]">
                    Sources: {entry.sources.join(', ')}
                  </p>
                ) : null}
              </div>
            );
          })}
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
