'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Tag, X } from 'lucide-react';
import type { CatalogItemDto } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { useToast } from '../../_components/global/ToastProvider';
import {
  formatPaiseToRupees,
  paiseToInputRupees,
  rupeesInputToPaise,
} from '../../_components/ledger/MoneyDisplay';
import { Button } from '../../_components/ui/button';
import GlideSelect from '../../_components/ui/GlideSelect';
import { Input } from '../../_components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../_components/ui/sheet';
import { Skeleton } from '../../_components/ui/skeleton';

const UNIT_OPTIONS = [
  { value: 'kg', label: 'Kilogram (kg)', tag: 'Weight' },
  { value: 'g', label: 'Gram (g)', tag: 'Weight' },
  { value: 'L', label: 'Litre (L)', tag: 'Volume' },
  { value: 'ml', label: 'Millilitre (ml)', tag: 'Volume' },
  { value: 'packet', label: 'Packet', tag: 'Pack' },
  { value: 'bottle', label: 'Bottle', tag: 'Unit' },
  { value: 'dozen', label: 'Dozen', tag: '12 pcs' },
  { value: 'pcs', label: 'Piece (pcs)', tag: 'Single' },
];

export default function OwnerCatalogPage() {
  const { showToast } = useToast();
  const [items, setItems] = useState<CatalogItemDto[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogItemDto | null>(null);
  const [canonicalName, setCanonicalName] = useState('');
  const [defaultUnit, setDefaultUnit] = useState('kg');
  const [priceRupees, setPriceRupees] = useState('');
  const [aliasesInput, setAliasesInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (items.length === 0) {
      setIsLoading(true);
    }
    setErrorState(null);
    try {
      const res = await apiRequest<{ ok: true; items: CatalogItemDto[] }>(
        '/api/owner/catalog',
      );
      setItems(res.items);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not load shop price list.';
      const requestId =
        err instanceof ApiClientError ? err.requestId : undefined;
      if (items.length > 0) {
        showToast({
          title: 'Refresh failed',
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
  }, [items.length, showToast]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await apiRequest<{ ok: true; items: CatalogItemDto[] }>(
          '/api/owner/catalog',
        );
        if (active) {
          setItems(res.items);
          setErrorState(null);
        }
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiClientError) {
          setErrorState({ message: err.message, requestId: err.requestId });
        } else {
          setErrorState({ message: 'Could not load shop price list.' });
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
  }, []);

  const openCreateSheet = () => {
    setEditingItem(null);
    setCanonicalName('');
    setDefaultUnit('kg');
    setPriceRupees('');
    setAliasesInput('');
    setFormError(null);
    setSheetOpen(true);
  };

  const openEditSheet = (item: CatalogItemDto) => {
    setEditingItem(item);
    setCanonicalName(item.canonicalName);
    setDefaultUnit(item.defaultUnit);
    setPriceRupees(paiseToInputRupees(item.unitPricePaise));
    setAliasesInput(item.aliases.join(', '));
    setFormError(null);
    setSheetOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) {
      return;
    }

    const cleanName = canonicalName.trim();
    const unitPricePaise = rupeesInputToPaise(priceRupees);
    if (!cleanName) {
      setFormError('Item name is required.');
      return;
    }
    if (unitPricePaise === null || unitPricePaise <= 0) {
      setFormError('Price must be greater than ₹0.');
      return;
    }

    const aliases = aliasesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingItem) {
        await apiRequest(`/api/owner/catalog/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            canonicalName: cleanName,
            defaultUnit,
            unitPricePaise,
            aliases,
          }),
        });
        showToast({
          title: `Updated ${cleanName}`,
          variant: 'success',
        });
      } else {
        await apiRequest('/api/owner/catalog', {
          method: 'POST',
          body: JSON.stringify({
            canonicalName: cleanName,
            defaultUnit,
            unitPricePaise,
            aliases,
          }),
        });
        showToast({
          title: `Added ${cleanName} to price list`,
          variant: 'success',
        });
      }
      setSheetOpen(false);
      await loadCatalog();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not save item. Please try again.';
      setFormError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (item: CatalogItemDto) => {
    if (togglingId) {
      return;
    }
    setTogglingId(item.id);
    try {
      await apiRequest(`/api/owner/catalog/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, isActive: !row.isActive } : row,
        ),
      );
      showToast({
        title: item.isActive
          ? `${item.canonicalName} paused`
          : `${item.canonicalName} activated`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not update status',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const query = search.trim().toLowerCase();
  const filteredItems = query
    ? items.filter(
      (item) =>
        item.canonicalName.toLowerCase().includes(query) ||
        item.aliases.some((a) => a.toLowerCase().includes(query)),
    )
    : items;

  return (
    <div className="space-y-8">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#0c2764] sm:text-5xl">
          Shop Catalogue
        </h1>
        <p className="mt-3 text-base text-[#314158]">
          Authoritative unit prices used for manual picking and bilingual shorthand orders.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex flex-1 items-center sm:max-w-md">
          <Search
            className="pointer-events-none absolute left-4 h-4 w-4 text-[#62748e]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items or Bengali/Banglish aliases…"
            className="pl-11 pr-11"
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch('')}
              className="absolute right-1.5 flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[12px] text-[#62748e] hover:bg-[#f1f5f9] hover:text-[#0f172b]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <Button
          type="button"
          onClick={openCreateSheet}
          className="w-full sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Item</span>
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
          onRetry={() => void loadCatalog()}
        />
      ) : filteredItems.length === 0 ? (
        <div className="rounded-[16px] border border-dashed border-[#e2e8f0] bg-white p-12 text-center">
          <Tag className="mx-auto mb-2 h-6 w-6 text-[#62748e]" aria-hidden="true" />
          <p className="text-lg font-bold text-[#0f172b]">
            {query ? `No items matching "${search.trim()}"` : 'Your price list is empty'}
          </p>
          <p className="mt-1 text-sm text-[#62748e]">
            Add staples like rice, atta, and mustard oil so customers and staff can tap to order.
          </p>
          {!query ? (
            <Button
              type="button"
              onClick={openCreateSheet}
              className="mt-4 w-full sm:w-auto"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add First Item</span>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[16px] border border-[#e2e8f0] bg-white shadow-[0_14px_34px_-12px_rgba(12,39,100,0.08)]">
          <div className="hidden items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-[#62748e] sm:flex">
            <span>Item &amp; Aliases</span>
            <span>Unit Rate</span>
          </div>
          <div className="divide-y divide-[#e2e8f0]">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-[#f8fafc] sm:flex-row sm:items-center sm:justify-between ${
                  item.isActive ? '' : 'bg-[#f8fafc]/70 opacity-75'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <h2 className="text-[15px] font-semibold text-[#0f172b]">
                      {item.canonicalName}
                    </h2>
                    {!item.isActive ? (
                      <span className="text-xs font-semibold uppercase tracking-tight text-[#62748e]">
                        Paused
                      </span>
                    ) : null}
                  </div>

                  {item.aliases.length > 0 ? (
                    <p className="text-sm text-[#62748e]">
                      {item.aliases.join(', ')}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                  <p className="text-[15px] font-semibold text-[#0f172b] tabular-nums">
                    {formatPaiseToRupees(item.unitPricePaise)}{' '}
                    <span className="text-sm font-normal text-[#62748e]">
                      / {item.defaultUnit}
                    </span>
                  </p>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditSheet(item)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={togglingId === item.id}
                      onClick={() => void handleToggleActive(item)}
                    >
                      <span>{item.isActive ? 'Pause' : 'Activate'}</span>
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <form onSubmit={handleSave} className="space-y-4">
            <SheetHeader>
              <SheetTitle>
                {editingItem ? 'Edit Price List Item' : 'Add Price List Item'}
              </SheetTitle>
              <SheetDescription>
                Add English, Bengali, or Banglish aliases so shorthand orders match automatically.
              </SheetDescription>
            </SheetHeader>

            {formError ? (
              <p
                role="alert"
                className="border-l-2 border-[#991b1b] pl-3 py-0.5 text-sm font-medium text-[#991b1b]"
              >
                {formError}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#0f172b]">
                Item Name <span aria-hidden="true">*</span>
              </label>
              <Input
                value={canonicalName}
                onChange={(e) => setCanonicalName(e.target.value)}
                placeholder="e.g., Aashirvaad Atta"
                disabled={isSaving}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#0f172b]">
                  Unit <span aria-hidden="true">*</span>
                </label>
                <GlideSelect
                  options={UNIT_OPTIONS}
                  value={defaultUnit}
                  onChange={setDefaultUnit}
                  ariaLabel="Default Unit"
                  showTags
                  accentColor="#0c2764"
                  surfaceColor="#ffffff"
                  highlightColor="#f1f5f9"
                  textColor="#0f172b"
                  size="md"
                  radius={12}
                  placement="bottom"
                  align="left"
                  popDuration={180}
                  glideDuration={220}
                  rememberPosition
                  disabled={isSaving}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#0f172b]">
                  Price per {defaultUnit} (₹) <span aria-hidden="true">*</span>
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  placeholder="e.g., 62"
                  disabled={isSaving}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#0f172b]">
                Aliases (comma-separated)
              </label>
              <Input
                value={aliasesInput}
                onChange={(e) => setAliasesInput(e.target.value)}
                placeholder="e.g., atta, wheat flour, আটা"
                disabled={isSaving}
              />
            </div>

            <Button type="submit" disabled={isSaving} className="w-full">
              {isSaving
                ? 'Saving…'
                : editingItem
                  ? 'Save Changes'
                  : 'Add to Price List'}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
