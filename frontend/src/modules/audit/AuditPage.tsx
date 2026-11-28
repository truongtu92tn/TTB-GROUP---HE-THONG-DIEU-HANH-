import { Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { AuditEntry } from '../../shared/types/ttb';
import { userDisplayName } from '../../shared/utils/ttb';

export function AuditPage() {
  const { auth } = useAuth();
  const data = auth.status === 'authenticated' ? auth.data : null;
  const auditRows = data?.audit ?? [];
  const users = data?.users ?? [];

  const colDefs = useMemo<ColDef<AuditEntry>[]>(
    () => [
      { field: 'at', headerName: 'Thời điểm', width: 220 },
      {
        field: 'actor',
        headerName: 'Người thao tác',
        flex: 1,
        minWidth: 180,
        valueGetter: (p) => (p.data ? userDisplayName(users, p.data.actor) : ''),
      },
      { field: 'action', headerName: 'Hành động', width: 160 },
      {
        headerName: 'Loại / Mã',
        flex: 1.2,
        minWidth: 200,
        valueGetter: (p) => (p.data ? `${p.data.kind} / ${p.data.rid}` : ''),
      },
    ],
    [users],
  );

  if (!data) return null;

  return (
    <>
      <div className="toolbar-bar">
        <ReportExportBar kind="audit" />
      </div>

      <section className="ttb-panel">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Lịch sử thao tác
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
          Máy chủ lưu người thao tác, trước và sau thay đổi (append-only). Giao diện hiển thị tóm tắt 300 lượt gần nhất.
        </Typography.Paragraph>
        <TtbGrid<AuditEntry>
          rowData={auditRows}
          columnDefs={colDefs}
          getRowId={(r) => String(r.seq)}
          height={540}
        />
      </section>
    </>
  );
}
