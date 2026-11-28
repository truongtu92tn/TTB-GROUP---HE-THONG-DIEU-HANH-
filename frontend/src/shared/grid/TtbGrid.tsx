import {
  ClientSideRowModelModule,
  LocaleModule,
  ModuleRegistry,
  PaginationModule,
  RowAutoHeightModule,
  TextFilterModule,
  ValidationModule,
  themeQuartz,
  type CellKeyDownEvent,
  type ColDef,
  type RowClickedEvent,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';

ModuleRegistry.registerModules([
  ClientSideRowModelModule,
  PaginationModule,
  RowAutoHeightModule,
  TextFilterModule,
  LocaleModule,
  ...(import.meta.env.DEV ? [ValidationModule] : []),
]);

// Giữ nguyên bộ màu thương hiệu TTB Group (#127160, #193431, #dce5df)
export const ttbGridTheme = themeQuartz.withParams({
  accentColor: '#127160',
  foregroundColor: '#193431',
  borderColor: '#dce5df',
  headerBackgroundColor: '#f6f8f4',
  headerTextColor: '#60736f',
  fontSize: 13,
  headerFontWeight: 600,
  headerHeight: 40,
  rowHeight: 54,
});

export const viGridLocale: Record<string, string> = {
  loadingOoo: 'Đang tải…',
  noRowsToShow: 'Chưa có dữ liệu phù hợp.',
  page: 'Trang',
  more: 'Thêm',
  to: 'đến',
  of: 'trên',
  nextPage: 'Trang sau',
  lastPage: 'Trang cuối',
  firstPage: 'Trang đầu',
  previousPage: 'Trang trước',
  pageSizeSelectorLabel: 'Số dòng:',
};

interface TtbGridProps<T> {
  rowData: T[];
  columnDefs: ColDef<T>[];
  getRowId: (row: T) => string;
  onRowClick?: (row: T) => void;
  height?: number | string;
  paginationPageSize?: number;
}

export function TtbGrid<T>({
  rowData,
  columnDefs,
  getRowId,
  onRowClick,
  height = 540,
  paginationPageSize = 20,
}: TtbGridProps<T>) {
  return (
    <div style={{ height, width: '100%' }} data-testid="ttb-grid">
      <AgGridReact<T>
        theme={ttbGridTheme}
        localeText={viGridLocale}
        rowData={rowData}
        columnDefs={columnDefs}
        defaultColDef={{
          resizable: true,
          sortable: true,
          suppressHeaderMenuButton: true,
          wrapText: true,
          autoHeight: true,
        }}
        getRowId={(p) => getRowId(p.data)}
        pagination
        paginationPageSize={paginationPageSize}
        paginationPageSizeSelector={[10, 20, 50, 100]}
        enableCellTextSelection
        ensureDomOrder
        onRowClicked={(e: RowClickedEvent<T>) => {
          if (!e.data) return;
          const target = e.event?.target as HTMLElement | null;
          if (target?.closest('button, a')) return;
          onRowClick?.(e.data);
        }}
        onCellKeyDown={(e: CellKeyDownEvent<T>) => {
          if ((e.event as KeyboardEvent | undefined)?.key === 'Enter' && e.data) {
            onRowClick?.(e.data);
          }
        }}
      />
    </div>
  );
}
