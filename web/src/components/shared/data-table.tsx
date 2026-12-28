import {
  flexRender, getCoreRowModel, getPaginationRowModel, getSortedRowModel, useReactTable, type ColumnDef, type RowSelectionState, type SortingState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export type Column<T> = ColumnDef<T, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export function DataTable<T extends { id: string }>({ rows, columns, sort, label, name, selected, onSelect, empty, pageSize = 10 }: {
  rows: T[]
  columns: Column<T>[]
  sort?: SortingState
  label: string
  /** What to call one row, for screen readers. */
  name: (row: T) => string
  selected?: string[]
  onSelect?: (ids: string[]) => void
  empty: ReactNode
  pageSize?: number
}) {
  const [sorting, setSorting] = useState<SortingState>(sort ?? [])
  const all = useMemo<Column<T>[]>(
    () =>
      onSelect
        ? [
            {
              id: 'select', enableSorting: false,
              header: ({ table }) => (
                <Checkbox aria-label="Select all on this page" checked={table.getIsAllPageRowsSelected()} onChange={(e) => table.toggleAllPageRowsSelected(e.target.checked)} />
              ),
              cell: ({ row }) => <Checkbox aria-label={`Select ${name(row.original)}`} checked={row.getIsSelected()} onChange={(e) => row.toggleSelected(e.target.checked)} />,
            },
            ...columns,
          ]
        : columns,
    [columns, onSelect, name],
  )
  const rowSelection: RowSelectionState = Object.fromEntries((selected ?? []).map((id) => [id, true]))
  const table = useReactTable({
    data: rows, columns: all, state: { sorting, rowSelection }, getRowId: (r) => r.id, onSortingChange: setSorting,
    onRowSelectionChange: (u) => onSelect?.(Object.entries(typeof u === 'function' ? u(rowSelection) : u).filter(([, v]) => v).map(([k]) => k)),
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } }, autoResetPageIndex: false,
  })
  const pages = table.getPageCount()
  const page = Math.min(table.getState().pagination.pageIndex, Math.max(0, pages - 1))
  if (page !== table.getState().pagination.pageIndex) table.setPageIndex(page)

  if (!rows.length) return <Card>{empty}</Card>
  return (
    <Card>
      <div className="relative overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
        <table className="w-full text-left">
          <thead className="border-b bg-background">
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => {
                  const dir = h.column.getIsSorted()
                  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ChevronsUpDown
                  const text = flexRender(h.column.columnDef.header, h.getContext())
                  return (
                    <th key={h.id} scope="col" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className="whitespace-nowrap px-3 py-2.5 text-[13px] font-medium text-muted-foreground">
                      {h.column.getCanSort() && h.column.columnDef.header ? (
                        <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={h.column.getToggleSortingHandler()}>
                          {text} <Icon className={cn('size-3.5', !dir && 'opacity-50')} aria-hidden />
                        </button>
                      ) : text}
                    </th>
                  )
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id} className={cn('border-b last:border-0', r.getIsSelected() ? 'bg-primary-soft' : 'hover:bg-background')}>
                {r.getVisibleCells().map((c) => (
                  <td key={c.id} className="px-3 py-2.5 align-middle">{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-[13px] text-muted-foreground">
        <span>{rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>Previous</Button>
            <span>Page {page + 1} of {pages}</span>
            <Button size="sm" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>Next</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
