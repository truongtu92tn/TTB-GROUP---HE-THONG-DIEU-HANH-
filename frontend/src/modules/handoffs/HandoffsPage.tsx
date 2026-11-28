import { PlusOutlined } from '@ant-design/icons';
import { Button, Input, Select, Space, Tag, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { HandoffRecord } from '../../shared/types/ttb';
import {
  HANDOFF_PARTICIPANT_LABELS,
  STATUS_LABELS,
  formatDateTime,
  isLateRecord,
  isReadOnlyRole,
  statusTagColor,
  userDisplayName,
} from '../../shared/utils/ttb';
import { HandoffModal } from './HandoffModal';

interface Props {
  view: 'active' | 'waiting' | 'closed';
}

export function HandoffsPage({ view }: Props) {
  const { auth, refreshState } = useAuth();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState<{ open: boolean; record: HandoffRecord | null }>({
    open: false,
    record: null,
  });

  const me = auth.status === 'authenticated' ? auth.user : null;
  const data = auth.status === 'authenticated' ? auth.data : null;
  const allHandoffs = data?.handoffs ?? [];
  const allUsers = data?.users ?? [];

  const viewRows = useMemo(
    () =>
      allHandoffs.filter((r) => {
        if (view === 'closed') return r.status === 'closed';
        if (view === 'waiting') return r.status === 'waiting_close';
        return r.status !== 'closed';
      }),
    [allHandoffs, view],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    return viewRows.filter((r) => {
      if (statusFilter === 'late' && !isLateRecord(r)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'late' && r.status !== statusFilter) return false;
      if (!q) return true;
      return JSON.stringify(r).toLocaleLowerCase('vi').includes(q);
    });
  }, [viewRows, query, statusFilter]);

  const readOnly = isReadOnlyRole(me?.role);

  const colDefs = useMemo<ColDef<HandoffRecord>[]>(
    () => [
      {
        field: 'title',
        headerName: 'Nội dung / Yêu cầu',
        flex: 1.5,
        minWidth: 230,
        cellRenderer: (p: { data?: HandoffRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <strong>{r.title}</strong>
              {r.request && <div style={{ fontSize: 12 }}>{r.request}</div>}
              {r.task_id && <div style={{ fontSize: 11, color: '#60736f' }}>Mã việc: {r.task_id}</div>}
            </div>
          );
        },
      },
      {
        headerName: 'Người gửi / Ban nhận',
        flex: 1.2,
        minWidth: 200,
        cellRenderer: (p: { data?: HandoffRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              {(r.participants || []).map((x, idx) => (
                <div key={idx}>
                  <b>{x.dept}:</b> {userDisplayName(allUsers, x.receiver)}
                </div>
              ))}
              <div style={{ color: '#60736f' }}>Người gửi: {userDisplayName(allUsers, r.sender)}</div>
            </div>
          );
        },
      },
      {
        field: 'due',
        headerName: 'Hạn / Trạng thái',
        width: 195,
        cellRenderer: (p: { data?: HandoffRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <div>{formatDateTime(r.due)}</div>
              <Space size={4} wrap>
                <Tag color={statusTagColor(r.status)}>{STATUS_LABELS[r.status] || r.status}</Tag>
                {isLateRecord(r) && <Tag color="red">Quá hạn</Tag>}
              </Space>
              {r.status === 'closed' && (
                <div style={{ fontSize: 11, color: '#60736f' }}>
                  Đóng: {formatDateTime(r.closed_at)} · {userDisplayName(allUsers, r.closed_by || r.sender)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        headerName: 'Phản hồi từng ban',
        flex: 1.4,
        minWidth: 230,
        cellRenderer: (p: { data?: HandoffRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              {(r.participants || []).map((x, idx) => (
                <div key={idx}>
                  <b>{x.dept || 'Ban phối hợp'}:</b>{' '}
                  {HANDOFF_PARTICIPANT_LABELS[x.status] || x.status} · {x.response || 'Chưa phản hồi'}
                </div>
              ))}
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
              cellRenderer: (p: { data?: HandoffRecord }) =>
                p.data ? (
                  <Button size="small" onClick={() => setEditing({ open: true, record: p.data! })}>
                    Chi tiết
                  </Button>
                ) : null,
            } as ColDef<HandoffRecord>,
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
          placeholder="Tìm nội dung, người gửi hoặc ban…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 280 }}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          style={{ width: 210 }}
          options={[
            { value: 'all', label: 'Tất cả trạng thái' },
            ...Array.from(new Set(viewRows.map((x) => x.status).filter(Boolean))).map((s) => ({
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
        <ReportExportBar kind="handoffs" />
      </div>

      <section className="ttb-panel">
        <TtbGrid<HandoffRecord>
          rowData={rows}
          columnDefs={colDefs}
          getRowId={(r) => r.id}
          onRowClick={readOnly ? undefined : (r) => setEditing({ open: true, record: r })}
          height={540}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          {rows.length} yêu cầu phối hợp
        </Typography.Text>
      </section>

      <HandoffModal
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
