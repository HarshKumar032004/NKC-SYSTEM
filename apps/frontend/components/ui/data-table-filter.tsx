import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from './button';
import { Input } from './input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface FilterOption {
  id: string;
  label: string;
  options: { label: string; value: string }[];
}

interface DataTableFilterProps {
  searchPlaceholder?: string;
  filters?: FilterOption[];
  onFilterChange: (filters: Record<string, string>) => void;
  /** Commit non-search filters immediately while search remains debounced. */
  onImmediateFilterChange?: (filters: Record<string, string>) => void;
  /**
   * Optional canonical values supplied by the page. Search draft state stays isolated
   * from echoes of previously committed searches so active keystrokes are never overwritten.
   */
  values?: Record<string, string>;
  debounceMs?: number;
}

function cleanFilterMap(source: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(source).filter(([, val]) => val !== '' && val !== 'ALL'),
  );
}

function extractSelectFilters(values?: Record<string, string>): Record<string, string> {
  if (!values) return {};
  return Object.fromEntries(Object.entries(values).filter(([k]) => k !== 'search'));
}

export function DataTableFilter({
  searchPlaceholder = 'Search…',
  filters = [],
  onFilterChange,
  onImmediateFilterChange,
  values,
  debounceMs = 300,
}: DataTableFilterProps) {
  const [searchDraft, setSearchDraft] = useState<string>(values?.search ?? '');
  const [selectDraft, setSelectDraft] = useState<Record<string, string>>(() =>
    extractSelectFilters(values),
  );

  const isSearchFocusedRef = useRef(false);
  const lastEmittedSearchRef = useRef<string>(values?.search ?? '');
  const prevPropSearchRef = useRef<string>(values?.search ?? '');
  const selectDraftRef = useRef(selectDraft);
  selectDraftRef.current = selectDraft;
  const searchDraftRef = useRef(searchDraft);
  searchDraftRef.current = searchDraft;

  // Sync non-search dropdown filters cleanly when parent canonical values change
  useEffect(() => {
    if (values === undefined) return;
    setSelectDraft(extractSelectFilters(values));

    // Sync search ONLY on genuine external reset/navigation (NOT stale echoes while typing)
    const propSearch = values.search ?? '';
    const propChanged = propSearch !== prevPropSearchRef.current;
    prevPropSearchRef.current = propSearch;

    if (!propChanged) return;
    if (propSearch === lastEmittedSearchRef.current) return;

    // External navigation or Clear button clicked outside while input is not mid-keystroke
    if (!isSearchFocusedRef.current || propSearch === '') {
      lastEmittedSearchRef.current = propSearch;
      setSearchDraft(propSearch);
    }
  }, [values]);

  // Debounce ONLY search commits cleanly without resetting input focus/value
  useEffect(() => {
    const handler = setTimeout(() => {
      if (searchDraft === lastEmittedSearchRef.current && values !== undefined) {
        return;
      }
      lastEmittedSearchRef.current = searchDraft;
      const merged = cleanFilterMap({
        ...selectDraftRef.current,
        search: searchDraft.trim(),
      });
      onFilterChange(merged);
    }, debounceMs);

    return () => clearTimeout(handler);
  }, [searchDraft, debounceMs, onFilterChange, values]);

  const handleSelectChange = (key: string, val: string) => {
    const nextSelects = { ...selectDraftRef.current, [key]: val };
    setSelectDraft(nextSelects);

    const merged = cleanFilterMap({
      ...nextSelects,
      search: searchDraftRef.current.trim(),
    });
    if (onImmediateFilterChange) {
      onImmediateFilterChange(merged);
    } else {
      onFilterChange(merged);
    }
  };

  const handleClearSearchOnly = () => {
    setSearchDraft('');
    lastEmittedSearchRef.current = '';
    const merged = cleanFilterMap(selectDraftRef.current);
    if (onImmediateFilterChange) {
      onImmediateFilterChange(merged);
    } else {
      onFilterChange(merged);
    }
  };

  const clearAllFilters = () => {
    setSearchDraft('');
    setSelectDraft({});
    lastEmittedSearchRef.current = '';
    if (onImmediateFilterChange) {
      onImmediateFilterChange({});
    } else {
      onFilterChange({});
    }
  };

  const hasActiveFilters =
    searchDraft.trim() !== '' ||
    Object.values(selectDraft).some((v) => v !== '' && v !== 'ALL');

  return (
    <div className="mb-4 flex w-full flex-col flex-wrap items-center gap-3 sm:flex-row">
      <div className="relative w-full flex-1 sm:min-w-[260px] sm:max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="text"
          inputMode="search"
          autoComplete="off"
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="bg-card pl-9 pr-8"
          value={searchDraft}
          onFocus={() => {
            isSearchFocusedRef.current = true;
          }}
          onBlur={() => {
            isSearchFocusedRef.current = false;
          }}
          onChange={(e) => setSearchDraft(e.target.value)}
        />
        {searchDraft && (
          <button
            type="button"
            onClick={handleClearSearchOnly}
            aria-label="Clear search query"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {filters.map((filter) => (
        <div key={filter.id} className="w-full sm:w-auto">
          <Select
            value={new Map(Object.entries(selectDraft)).get(filter.id) || 'ALL'}
            onValueChange={(val) => handleSelectChange(filter.id, val)}
          >
            <SelectTrigger aria-label={filter.label} className="w-full bg-card sm:w-[160px]">
              <SelectValue placeholder={filter.label} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All {filter.label}</SelectItem>
              {filter.options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}

      {hasActiveFilters && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearAllFilters}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Clear
        </Button>
      )}
    </div>
  );
}
