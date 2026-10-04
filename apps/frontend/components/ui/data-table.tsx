"use client"

import * as React from "react"
import {
  flexRender,
  type Table as ReactTable,
} from "@tanstack/react-table"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TableSkeleton } from "@/components/ui/skeleton"

export interface DataTablePaginationProps {
  pageIndex: number
  pageCount: number
  canPreviousPage: boolean
  canNextPage: boolean
  onPreviousPage: () => void
  onNextPage: () => void
}

export function DataTablePagination({
  pageIndex,
  pageCount,
  canPreviousPage,
  canNextPage,
  onPreviousPage,
  onNextPage,
}: DataTablePaginationProps) {
  return (
    <nav
      aria-label="Table pagination"
      className="flex items-center justify-between gap-4 border-t border-border bg-surface-muted px-4 py-3"
    >
      <p className="text-sm text-content-muted">
        Page <span className="numeric font-medium text-foreground">{pageIndex + 1}</span>{" "}
        of <span className="numeric font-medium text-foreground">{Math.max(pageCount, 1)}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous page"
          disabled={!canPreviousPage}
          onClick={onPreviousPage}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next page"
          disabled={!canNextPage}
          onClick={onNextPage}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  )
}

export interface DataTableProps<TData> {
  table: ReactTable<TData>
  caption?: React.ReactNode
  isLoading?: boolean
  loadingRows?: number
  emptyState?: React.ReactNode
  errorState?: React.ReactNode
  pagination?: DataTablePaginationProps
  className?: string
}

/**
 * Shared TanStack table presentation layer.
 * Columns own their rendering, alignment, status cells, and selection behavior;
 * this component owns the consistent shell and state treatment.
 */
export function DataTable<TData>({
  table,
  caption,
  isLoading = false,
  loadingRows = 5,
  emptyState = "No results found.",
  errorState,
  pagination,
  className,
}: DataTableProps<TData>) {
  const rows = table.getRowModel().rows
  const columnCount = Math.max(table.getAllLeafColumns().length, 1)

  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-surface", className)}>
      {isLoading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <TableSkeleton rows={loadingRows} columns={columnCount} />
        </div>
      ) : errorState ? (
        <div role="alert" aria-live="assertive" className="px-4 py-10 text-center text-sm text-destructive">
          {errorState}
        </div>
      ) : rows.length === 0 ? (
        <div role="status" aria-live="polite" className="px-4 py-10 text-center text-sm text-content-muted">
          {emptyState}
        </div>
      ) : (
        <div className="overflow-x-auto overscroll-x-contain">
          <Table className="data-table">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id} colSpan={header.colSpan}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {pagination ? <DataTablePagination {...pagination} /> : null}
    </div>
  )
}
