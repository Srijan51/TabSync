'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  ChevronRight,
  Package,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { CustomerSummaryDto } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { StillLearningIndicator } from '../../_components/global/StillLearningIndicator';
import { useToast } from '../../_components/global/ToastProvider';
import { AddCustomerSheet } from '../../_components/ledger/AddCustomerSheet';
import { MoneyDisplay } from '../../_components/ledger/MoneyDisplay';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';
import { Skeleton } from '../../_components/ui/skeleton';

export default function CustomersLedgerListPage() {
  const { showToast } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerSummaryDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);
  const [addSheetOpen, setAddSheetOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchCustomers = useCallback(
    async (query: string) => {
      if (customers.length === 0) {
        setIsLoading(true);
      }
      setErrorState(null);
      try {
        const qs = query ? `?search=${encodeURIComponent(query)}` : '';
        const res = await apiRequest<{
          ok: true;
          customers: CustomerSummaryDto[];
        }>(`/api/owner/customers${qs}`);
        setCustomers(res.customers);
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Could not load your customer ledger.';
        const requestId =
          err instanceof ApiClientError ? err.requestId : undefined;
        if (customers.length > 0) {
          showToast({
            title: 'Could not refresh ledger',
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
    [customers.length, showToast],
  );

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const qs = debouncedQuery
          ? `?search=${encodeURIComponent(debouncedQuery)}`
          : '';
        const res = await apiRequest<{
          ok: true;
          customers: CustomerSummaryDto[];
        }>(`/api/owner/customers${qs}`);
        if (active) {
          setCustomers(res.customers);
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
            message: 'Could not load your customer ledger.',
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
  }, [debouncedQuery]);

  return (
    <div className="space-y-8">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#0c2764] sm:text-5xl">
          Customer Ledger
        </h1>
        <p className="mt-3 text-base text-[#314158]">
          All regular shop accounts sorted by highest pending balance first.
        </p>
      </div>

      {/* Toolbar: Search + Add Regular */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex flex-1 items-center sm:max-w-md">
          <Search
            className="pointer-events-none absolute left-4 h-4 w-4 text-[#62748e]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => {
              setIsLoading(true);
              setSearchInput(e.target.value);
            }}
            placeholder="Search by customer name or phone…"
            className="pl-11 pr-11"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setIsLoading(true);
                setSearchInput('');
              }}
              className="absolute right-1.5 flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[12px] text-[#62748e] hover:bg-[#f1f5f9] hover:text-[#0f172b]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <Button
          type="button"
          onClick={() => setAddSheetOpen(true)}
          className="w-full sm:w-auto"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Add Regular</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="divide-y divide-[#e2e8f0] overflow-hidden rounded-[16px] border border-[#e2e8f0] bg-white">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="p-6">
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      ) : errorState ? (
        <SafeErrorCard
          message={errorState.message}
          requestId={errorState.requestId}
          onRetry={() => void fetchCustomers(debouncedQuery)}
        />
      ) : customers.length === 0 ? (
        debouncedQuery ? (
          <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-10 text-center">
            <p className="text-lg font-bold text-[#0f172b]">
              No customer matching &lsquo;{debouncedQuery}&rsquo;.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsLoading(true);
                setSearchInput('');
              }}
              className="mt-4"
            >
              Clear Search
            </Button>
          </div>
        ) : (
          <div className="rounded-[16px] border border-dashed border-[#e2e8f0] bg-white p-12 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#f1f5f9] text-[#0c2764]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-[#0f172b]">
              Your digital ledger is empty.
            </p>
            <p className="mt-1 text-sm text-[#62748e]">
              Add your first regular from your paper diary in 10 seconds.
            </p>
            <Button
              type="button"
              onClick={() => setAddSheetOpen(true)}
              className="mt-5 w-full sm:w-auto"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add Regular</span>
            </Button>
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-[16px] border border-[#e2e8f0] bg-white shadow-[0_14px_34px_-12px_rgba(12,39,100,0.08)]">
          <div className="hidden items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-[#62748e] sm:flex">
            <span>Customer</span>
            <span>Balance</span>
          </div>
          <div className="divide-y divide-[#e2e8f0]">
            {customers.map((customer) => {
              const parts = customer.name.trim().split(/\s+/);
              const initials =
                parts.length >= 2
                  ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase()
                  : customer.name.slice(0, 2).toUpperCase() || 'CU';
              return (
                <Link
                  key={customer.id}
                  href={`/customers/${customer.id}`}
                  className="group flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-[#f8fafc] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] text-xs font-bold text-[#0c2764]">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="truncate text-[15px] font-semibold text-[#0f172b] group-hover:text-[#0c2764] group-hover:underline">
                          {customer.name}
                        </span>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-[#62748e] group-hover:text-[#0c2764]"
                          aria-hidden="true"
                        />
                        <span className="text-sm text-[#62748e] tabular-nums">
                          {customer.phone}
                        </span>
                      </div>

                      {(customer.pendingDeliveriesCount > 0 ||
                        customer.nextPromiseDate ||
                        customer.memoryLearningUntil) ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {customer.pendingDeliveriesCount > 0 ? (
                            <Badge variant="default">
                              <Package className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {customer.pendingDeliveriesCount}{' '}
                                {customer.pendingDeliveriesCount === 1
                                  ? 'delivery'
                                  : 'deliveries'}
                              </span>
                            </Badge>
                          ) : null}
                          {customer.nextPromiseDate ? (
                            <Badge variant="warning">
                              <CalendarClock className="h-3 w-3" aria-hidden="true" />
                              <span>Promise: {customer.nextPromiseDate}</span>
                            </Badge>
                          ) : null}
                          <StillLearningIndicator
                            memoryLearningUntil={customer.memoryLearningUntil}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="pl-12 shrink-0 sm:pl-0 sm:text-right">
                    <MoneyDisplay paise={customer.balancePaise} size="md" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <AddCustomerSheet
        open={addSheetOpen}
        onOpenChange={setAddSheetOpen}
        onCreated={() => {
          void fetchCustomers(debouncedQuery);
        }}
      />
    </div>
  );
}
