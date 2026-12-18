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
import { Badge } from '../../_components/ui/badge';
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
          ? `${err.message}${err.requestId ? ` (Ref: ${err.requestId})` : ''}`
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
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-black pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
            Shop Price List
          </h1>
          <p className="text-sm text-[#666664]">
            Used for manual item picking and deterministic pricing of shorthand orders
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreateSheet}
          className="w-full sm:w-auto"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>+ Add Item</span>
        </Button>
      </div>

      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-4 h-5 w-5 text-[#666664]"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search items or Bengali/Banglish aliases…"
          className="pl-12 pr-12"
        />
        {search ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearch('')}
            className="absolute right-1.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-black hover:bg-[#fff6d2]"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-20 w-full" />
          ))}
        </div>
      ) : errorState ? (
        <SafeErrorCard
          message={errorState.message}
          requestId={errorState.requestId}
          onRetry={() => void loadCatalog()}
        />
      ) : filteredItems.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-black bg-white p-8 text-center">
          <Tag className="mx-auto mb-2 h-7 w-7 text-black" aria-hidden="true" />
          <p className="font-display text-lg font-bold text-black">
            {query ? `No items matching "${search.trim()}"` : 'Your price list is empty'}
          </p>
          <p className="mt-1 text-sm text-[#666664]">
            Add staples like rice, atta, and mustard oil so customers and staff can tap to order.
          </p>
          {!query ? (
            <Button
              type="button"
              onClick={openCreateSheet}
              className="mt-4 w-full sm:w-auto"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              <span>+ Add First Item</span>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="divide-y divide-[#cccbc7] overflow-hidden rounded-[20px] border border-black bg-white">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                item.isActive ? 'bg-white' : 'bg-[#fff6d2]/50 opacity-75'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-extrabold text-black">
                    {item.canonicalName}
                  </h2>
                  <Badge variant={item.isActive ? 'advance' : 'neutral'}>
                    {item.isActive ? 'Active' : 'Paused'}
                  </Badge>
                </div>

                {item.aliases.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.aliases.map((alias, idx) => (
                      <Badge key={`${alias}-${idx}`} variant="neutral">
                        {alias}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                <p className="font-mono text-lg font-medium text-black tabular-nums">
                  {formatPaiseToRupees(item.unitPricePaise)}{' '}
                  <span className="font-sans text-sm text-[#666664]">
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
                    <Pencil className="h-4 w-4" aria-hidden="true" />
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
              <div
                role="alert"
                className="rounded-[16px] border-[1.5px] border-black bg-[#fff6d2] p-3.5 text-sm font-bold text-black"
              >
                {formError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-black">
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
                <label className="block text-sm font-bold text-black">
                  Unit <span aria-hidden="true">*</span>
                </label>
                <GlideSelect
                  options={UNIT_OPTIONS}
                  value={defaultUnit}
                  onChange={setDefaultUnit}
                  ariaLabel="Default Unit"
                  showTags
                  accentColor="#ffd801"
                  surfaceColor="#ffffff"
                  highlightColor="#fff6d2"
                  textColor="#000000"
                  size="md"
                  radius={9999}
                  placement="bottom"
                  align="left"
                  popDuration={180}
                  glideDuration={220}
                  rememberPosition
                  disabled={isSaving}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-bold text-black">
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
              <label className="block text-sm font-bold text-black">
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
