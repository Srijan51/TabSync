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
import { AddCustomerSheet } from '../../_components/ledger/AddCustomerSheet';
import { MoneyDisplay } from '../../_components/ledger/MoneyDisplay';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';
import { Skeleton } from '../../_components/ui/skeleton';

export default function CustomersLedgerListPage() {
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

  const fetchCustomers = useCallback(async (query: string) => {
    setIsLoading(true);
    setErrorState(null);
    try {
      const qs = query ? `?search=${encodeURIComponent(query)}` : '';
      const res = await apiRequest<{
        ok: true;
        customers: CustomerSummaryDto[];
      }>(`/api/owner/customers${qs}`);
      setCustomers(res.customers);
    } catch (err) {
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
      setIsLoading(false);
    }
  }, []);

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
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
            Customer Khata
          </h1>
          <p className="text-sm text-stone-600">
            Sorted by highest pending due first
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setAddSheetOpen(true)}
          className="w-full sm:w-auto"
        >
          <UserPlus className="h-5 w-5" aria-hidden="true" />
          <span>+ Add Regular</span>
        </Button>
      </div>

      {/* Sticky Search Bar */}
      <div className="sticky top-[98px] z-20 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5]/95 p-2 backdrop-blur sm:top-[104px]">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3.5 h-5 w-5 text-stone-400"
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
              className="absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full rounded-xl" />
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
          <div className="rounded-xl border border-[#E5E0D8] bg-white p-6 text-center shadow-sm">
            <p className="text-base font-semibold text-stone-900">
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
          <div className="rounded-xl border border-dashed border-[#E5E0D8] bg-white p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-900">
              <Users className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-base font-semibold text-stone-900">
              Your digital ledger is empty.
            </p>
            <p className="mt-1 text-sm text-stone-600">
              Add your first regular from your paper diary in 10 seconds.
            </p>
            <Button
              type="button"
              onClick={() => setAddSheetOpen(true)}
              className="mt-4 w-full sm:w-auto"
            >
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              <span>+ Add Regular</span>
            </Button>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {customers.map((customer) => (
            <Link
              key={customer.id}
              href={`/customers/${customer.id}`}
              className="group flex flex-col justify-between rounded-xl border border-[#E5E0D8] bg-white p-4 shadow-sm transition-colors hover:border-blue-900/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate text-base font-bold text-stone-900 group-hover:text-blue-900">
                      {customer.name}
                    </h2>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-stone-400 group-hover:text-blue-900"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-sm text-stone-600 tabular-nums">
                    {customer.phone}
                  </p>
                </div>
                <MoneyDisplay paise={customer.balancePaise} size="md" />
              </div>

              {(customer.pendingDeliveriesCount > 0 ||
                customer.nextPromiseDate ||
                customer.memoryLearningUntil) ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5E0D8] pt-2.5">
                  {customer.pendingDeliveriesCount > 0 ? (
                    <Badge variant="default">
                      <Package className="h-3.5 w-3.5" aria-hidden="true" />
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
                      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Promise: {customer.nextPromiseDate}</span>
                    </Badge>
                  ) : null}
                  <StillLearningIndicator
                    memoryLearningUntil={customer.memoryLearningUntil}
                  />
                </div>
              ) : null}
            </Link>
          ))}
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
