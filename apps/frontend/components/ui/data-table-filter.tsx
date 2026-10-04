import React, { useEffect, useRef, useState } from 'react';
import { Input } from './input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { Button } from './button';
import { Search, X } from 'lucide-react';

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
   * Optional canonical values supplied by the page. The component keeps only
   * a short-lived draft while the debounced change is committed by the page.
   */
  values?: Record<string, string>;
  debounceMs?: number;
}

export function DataTableFilter({
  searchPlaceholder = 'Search…',
  filters = [],
  onFilterChange,
  onImmediateFilterChange,
  values,
  debounceMs = 300,
}: DataTableFilterProps) {
  const [draftValues, setDraftValues] = useState<Record<string, string>>(values ?? {});
  const skipNextChangeRef = useRef(false);
  const draftValuesRef = useRef(draftValues);
  draftValuesRef.current = draftValues;

  useEffect(() => {
    if (values === undefined) return;

    skipNextChangeRef.current = true;
    setDraftValues(values);
  }, [values]);

  const debouncedDependency = onImmediateFilterChange ? draftValues.search || '' : draftValues;

  useEffect(() => {
    const valuesToCommit = onImmediateFilterChange
      ? { search: draftValuesRef.current.search || '' }
      : draftValuesRef.current;

    const handler = setTimeout(() => {
      if (skipNextChangeRef.current) {
        skipNextChangeRef.current = false;
        return;
      }

      // Clean up empty values
      const cleaned: Record<string, string> = {};
      Object.keys(valuesToCommit).forEach((key) => {
        if (valuesToCommit[key] !== '' && valuesToCommit[key] !== 'ALL') {
          cleaned[key] = valuesToCommit[key];
        }
      });
      onFilterChange(cleaned);
    }, debounceMs);

    return () => clearTimeout(handler);
  }, [debouncedDependency, onFilterChange, debounceMs, onImmediateFilterChange]);

  const handleValueChange = (key: string, val: string) => {
    skipNextChangeRef.current = false;
    const nextValues = { ...draftValues, [key]: val };
    setDraftValues(nextValues);

    if (onImmediateFilterChange && key !== 'search') {
      const cleaned = Object.fromEntries(
        Object.entries(nextValues).filter(([, value]) => value !== '' && value !== 'ALL'),
      );
      onImmediateFilterChange(cleaned);
    }
  };

  const clearFilters = () => {
    skipNextChangeRef.current = Boolean(onImmediateFilterChange);
    setDraftValues({});
    onImmediateFilterChange?.({});
  };

  const hasActiveFilters = Object.keys(draftValues).some(
    (k) => draftValues[k] !== '' && draftValues[k] !== 'ALL',
  );

  return (
    <div className="flex flex-col sm:flex-row flex-wrap gap-3 items-center w-full mb-4">
      <div className="relative flex-1 w-full sm:min-w-[250px] sm:max-w-md">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="bg-surface pl-8"
          value={draftValues.search || ''}
          onChange={(e) => handleValueChange('search', e.target.value)}
        />
      </div>

      {filters.map((filter) => (
        <div key={filter.id} className="w-full sm:w-auto">
          <Select
            value={draftValues[filter.id] || 'ALL'}
            onValueChange={(val) => handleValueChange(filter.id, val)}
          >
            <SelectTrigger aria-label={filter.label} className="w-full bg-surface sm:w-[160px]">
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
          variant="ghost"
          size="sm"
          onClick={clearFilters}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="mr-1 h-4 w-4" aria-hidden="true" />
          Clear
        </Button>
      )}
    </div>
  );
}
