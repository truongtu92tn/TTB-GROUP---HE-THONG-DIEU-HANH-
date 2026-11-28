import { PlusOutlined } from '@ant-design/icons';
import { Button, Input, Select, Space, Tag, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { DecisionRecord } from '../../shared/types/ttb';
import {
  STATUS_LABELS,
  formatDateTime,
  isLateRecord,
  isReadOnlyRole,
  statusTagColor,
  userDisplayName,
} from '../../shared/utils/ttb';
import { DecisionModal } from './DecisionModal';

export function DecisionsPage() {
  const { auth, refreshState } = useAuth();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState<{ open: boolean; record: DecisionRecord | null }>({
    open: false,
    record: null,
  });

  const me = auth.status === 'authenticated' ? auth.user : null;
  const data = auth.status === 'authenticated' ? auth.data : null;
  const allDecisions = data?.decisions ?? [];
  const allUsers = data?.users ?? [];
  const readOnly = isReadOnlyRole(me?.role);

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    return allDecisions.filter((r) => {
      if (statusFilter === 'late' && !isLateRecord(r)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'late' && r.status !== statusFilter) return false;
      if (!q) return true;
      return JSON.stringify(r).toLocaleLowerCase('vi').includes(q);
    });
  }, [allDecisions, query, statusFilter]);

  const colDefs = useMemo<ColDef<DecisionRecord>[]>(
    () => [
      {
        field: 'title',
        headerName: 'Đề xuất / Nội dung',
        flex: 1.6,
        minWidth: 230,
        cellRenderer: (p: { data?: DecisionRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <strong>{r.title}</strong>
              {r.proposal && <div style={{ fontSize: 12 }}>{r.proposal}</div>}
              <div style={{ fontSize: 11, color: '#60736f' }}>{r.dept}</div>
            </div>
          );
        },
      },
      {
        headerName: 'Trách nhiệm / Phê duyệt',
        flex: 1.1,
        minWidth: 190,
        cellRenderer: (p: { data?: DecisionRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              <div>Thực hiện: {userDisplayName(allUsers, r.owner)}</div>
              <div style={{ color: '#60736f' }}>Duyệt: {userDisplayName(allUsers, r.approver)}</div>
            </div>
          );
        },
      },
      {
        field: 'due',
        headerName: 'Hạn / Trạng thái',
        width: 185,
        cellRenderer: (p: { data?: DecisionRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <div>{formatDateTime(r.due)}</div>
              <Space size={4} wrap>
                <Tag color={statusTagColor(r.status)}>{STATUS_LABELS[r.status] || r.status}</Tag>
                {isLateRecord(r) && <Tag color="red">Quá hạn</Tag>}
              </Space>
            </div>
          );
        },
      },
      {
        headerName: 'Kết quả / Bằng chứng',
        flex: 1.3,
        minWidth: 210,
        cellRenderer: (p: { data?: DecisionRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              <div>{r.result || 'Chưa cập nhật'}</div>
              <div style={{ color: '#60736f' }}>{r.evidence || 'Chưa có bằng chứng'}</div>
            </div>
          );
        },
      },
      ...(readOnly
        ? []
        : [
            {
              headerName: '',
              width: 100,
              sortable: false,
              cellRenderer: (p: { data?: DecisionRecord }) =>
                p.data ? (
                  <Button size="small" onClick={() => setEditing({ open: true, record: p.data! })}>
                    Chi tiết
                  </Button>
                ) : null,
            } as ColDef<DecisionRecord>,
          ]),
    ],
    [allUsers, readOnly],
  );

  if (!me || !data) return null;

  return (
    <>
      <div className="toolbar-bar">
        <Input
          allowClear
          placeholder="Tìm nội dung, người duyệt hoặc ban…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 280 }}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          style={{ width: 200 }}
          options={[
            { value: 'all', label: 'Tất cả trạng thái' },
            ...Array.from(new Set(allDecisions.map((x) => x.status).filter(Boolean))).map((s) => ({
              value: s,
              label: STATUS_LABELS[s] || s,
            })),
            { value: 'late', label: 'Quá hạn' },
          ]}
        />
        {!readOnly && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setEditing({ open: true, record: null })}
          >
            Thêm bản ghi
          </Button>
        )}
        <ReportExportBar kind="decisions" />
      </div>

      <section className="ttb-panel">
        <TtbGrid<DecisionRecord>
          rowData={rows}
          columnDefs={colDefs}
          getRowId={(r) => r.id}
          onRowClick={readOnly ? undefined : (r) => setEditing({ open: true, record: r })}
          height={540}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          {rows.length} quyết định
        </Typography.Text>
      </section>

      <DecisionModal
        open={editing.open}
        record={editing.record}
        me={me}
        data={data}
        onClose={() => setEditing({ open: false, record: null })}
        onSaved={refreshState}
      />
    </>
  );
}
