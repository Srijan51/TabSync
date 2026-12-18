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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-black pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
            What TabSync Remembers
          </h1>
          <p className="text-sm text-[#666664]">
            Each regular has strictly isolated memory inside Geniffy.
          </p>
        </div>

        <div className="w-full sm:w-72">
          <GlideSelect
            options={[
              { value: '', label: 'All Regular Customers', tag: 'All' },
              ...customerOptions.map((c) => ({
                value: c.id,
                label: c.name,
                tag: 'Khata',
              })),
            ]}
            value={selectedCustomerId}
            onChange={(nextVal) => {
              setIsLoading(true);
              setSelectedCustomerId(nextVal);
            }}
            ariaLabel="Filter memory by customer"
            showTags
            accentColor="#ffd801"
            surfaceColor="#ffffff"
            highlightColor="#fff6d2"
            textColor="#000000"
            size="md"
            radius={9999}
            placement="bottom"
            align="right"
            popDuration={180}
            glideDuration={220}
            rememberPosition
          />
        </div>
      </div>

      {/* MemorySyncStatusCard */}
      {data ? (
        <div className="flex flex-col gap-3 rounded-[20px] border border-black bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black ${
                data.memoryOnline ? 'bg-[#ffd801] text-black' : 'bg-[#fff6d2] text-black'
              }`}
            >
              {data.memoryOnline ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="font-display text-base font-extrabold text-black">
                Geniffy Memory:{' '}
                <span>{data.memoryOnline ? 'Online' : 'Offline Fallback'}</span>
              </p>
              <p className="text-sm text-[#666664]">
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
              className="space-y-3 rounded-[20px] border border-[#cccbc7] bg-white p-6"
            >
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-12 w-full rounded-full" />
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
        <div className="rounded-[20px] border border-dashed border-black bg-white p-8 text-center">
          <Brain className="mx-auto mb-2 h-7 w-7 text-black" aria-hidden="true" />
          <p className="font-display text-lg font-bold text-black">
            TabSync hasn&apos;t learned anything about this customer yet.
          </p>
          <p className="mt-1 text-sm text-[#666664]">
            Add a quick note or confirm an order from their khata page.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {data.entries.map((entry) => (
            <div
              key={entry.customerId}
              className="flex flex-col justify-between space-y-4 rounded-[20px] border border-[#cccbc7] bg-white p-6"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link
                      href={`/customers/${entry.customerId}`}
                      className="font-display text-lg font-extrabold text-black underline-offset-4 hover:underline"
                    >
                      {entry.customerName}
                    </Link>
                    <p className="font-mono text-xs text-[#666664]">
                      {entry.geniffySpaceId}
                    </p>
                  </div>
                  <StillLearningIndicator
                    memoryLearningUntil={entry.memoryLearningUntil}
                    forceActive={entry.learningInProgress}
                  />
                </div>

                {entry.contextSummary ? (
                  <p className="whitespace-pre-line rounded-[16px] border border-[#cccbc7] bg-[#fff6d2]/60 p-4 text-sm leading-relaxed text-black">
                    {entry.contextSummary}
                  </p>
                ) : (
                  <p className="rounded-[16px] border border-dashed border-[#cccbc7] bg-[#fff6d2]/40 p-4 text-sm text-[#666664]">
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

              <div className="grid grid-cols-2 gap-2.5 border-t border-[#cccbc7] pt-4">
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
                  variant="secondary"
                  size="sm"
                  onClick={() => setForgetTarget(entry)}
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
