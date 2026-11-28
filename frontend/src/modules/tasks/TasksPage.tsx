import { UploadOutlined, DownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Input, Select, Space, Tag, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest, apiUrl } from '../../shared/api/client';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { TaskRecord } from '../../shared/types/ttb';
import {
  STATUS_LABELS,
  formatDateTime,
  isLateRecord,
  isReadOnlyRole,
  statusTagColor,
  userDisplayName,
} from '../../shared/utils/ttb';
import { TaskEditorModal } from './TaskEditorModal';

interface Props {
  acceptedOnly?: boolean;
}

export function TasksPage({ acceptedOnly = false }: Props) {
  const { auth, refreshState } = useAuth();
  const { message, modal } = App.useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [editing, setEditing] = useState<{ open: boolean; record: TaskRecord | null }>({
    open: false,
    record: null,
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const me = auth.status === 'authenticated' ? auth.user : null;
  const data = auth.status === 'authenticated' ? auth.data : null;
  const readOnly = isReadOnlyRole(me?.role);
  const allTasks = data?.tasks ?? [];
  const allUsers = data?.users ?? [];

  const baseRows = useMemo(
    () =>
      allTasks.filter((r) =>
        acceptedOnly ? r.status === 'accepted' : r.status !== 'accepted',
      ),
    [allTasks, acceptedOnly],
  );

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: 'Tất cả trạng thái' },
      ...Array.from(new Set(baseRows.map((x) => x.status).filter(Boolean))).map((s) => ({
        value: s,
        label: STATUS_LABELS[s] || s,
      })),
      { value: 'late', label: 'Quá hạn' },
    ],
    [baseRows],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    return baseRows.filter((r) => {
      if (statusFilter === 'late' && !isLateRecord(r)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'late' && r.status !== statusFilter) return false;
      if (!q) return true;
      return JSON.stringify(r).toLocaleLowerCase('vi').includes(q);
    });
  }, [baseRows, query, statusFilter]);

  const handleImportFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      message.error('Chỉ nhận file Excel .xlsx.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      message.error('File vượt quá 10 MB.');
      return;
    }
    const b64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(new Error('Không đọc được file.'));
      reader.readAsDataURL(file);
    });
    try {
      const preview = await apiRequest<{ preview: boolean; valid_count: number }>('import-tasks', {
        file_base64: b64,
        confirm: false,
      });
      if (!preview.preview || !preview.valid_count) {
        message.warning('File không có công việc hợp lệ.');
        return;
      }
      modal.confirm({
        title: `Nhập ${preview.valid_count} công việc từ Excel?`,
        content: `File "${file.name}" có ${preview.valid_count} công việc hợp lệ. Hệ thống sẽ tạo mã công việc tự động.`,
        okText: 'Nhập toàn bộ',
        cancelText: 'Hủy',
        onOk: async () => {
          const done = await apiRequest<{ created: number }>('import-tasks', {
            file_base64: b64,
            confirm: true,
          });
          await refreshState();
          message.success(`Đã nhập thành công ${done.created} công việc.`);
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        modal.error({
          title: err.message,
          content: err.details?.length ? (
            <pre style={{ maxHeight: 280, overflow: 'auto', fontSize: 12 }}>{err.details.join('\n')}</pre>
          ) : null,
        });
      } else {
        message.error((err as Error).message || 'Không nhập được file.');
      }
    }
  };

  const handleDeleteTask = (r: TaskRecord) => {
    modal.confirm({
      title: 'Xác nhận xóa công việc',
      content: `${r.task_code ? `${r.task_code} · ` : ''}${r.title}. Nhật ký hệ thống vẫn lưu nội dung trước khi xóa.`,
      okText: 'Xóa',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await apiRequest('admin/delete-task', { id: r.id, revision: Number(r._rev || 0) });
          await refreshState();
          message.success('Đã xóa công việc.');
        } catch (err) {
          message.error(err instanceof ApiError ? err.message : 'Không xóa được công việc.');
        }
      },
    });
  };

  const colDefs = useMemo<ColDef<TaskRecord>[]>(
    () => [
      {
        colId: 'title',
        headerName: 'Nội dung / Sản phẩm',
        flex: 1.8,
        minWidth: 260,
        valueGetter: (p) => `${p.data?.task_code || ''} ${p.data?.title || ''}`,
        cellRenderer: (p: { data?: TaskRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <div>
                {r.task_code && <Tag>{r.task_code}</Tag>}
                <strong>{r.title}</strong>
              </div>
              {r.expected && <div style={{ fontSize: 12 }}>{r.expected}</div>}
              <div style={{ fontSize: 11, color: '#60736f' }}>
                {r.dept} {r.priority ? <Tag style={{ marginLeft: 4 }}>{r.priority}</Tag> : null}
              </div>
            </div>
          );
        },
      },
      {
        colId: 'people',
        headerName: 'Chịu trách nhiệm',
        flex: 1.2,
        minWidth: 200,
        cellRenderer: (p: { data?: TaskRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              <div>
                <b>Phụ trách:</b> {userDisplayName(allUsers, r.owner || r.assigned_by)}
              </div>
              <div style={{ color: '#60736f' }}>
                Thực hiện: {userDisplayName(allUsers, r.executor || r.owner)}
              </div>
              <div style={{ color: '#60736f' }}>
                Nghiệm thu: {userDisplayName(allUsers, r.reviewer || r.owner)}
              </div>
            </div>
          );
        },
      },
      {
        colId: 'due',
        field: 'due',
        headerName: 'Hạn / Trạng thái',
        width: 195,
        cellRenderer: (p: { data?: TaskRecord }) => {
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
        colId: 'result',
        headerName: 'Kết quả / Điểm',
        flex: 1.3,
        minWidth: 220,
        cellRenderer: (p: { data?: TaskRecord }) => {
          const r = p.data;
          if (!r) return null;
          const score =
            r.timing !== '' && r.timing != null && r.quality !== '' && r.quality != null
              ? ((Number(r.timing) + Number(r.quality)) / 2).toFixed(1)
              : '—';
          return (
            <div style={{ fontSize: 12, lineHeight: 1.45, padding: '4px 0' }}>
              <div>{r.result || 'Chưa cập nhật'}</div>
              <div style={{ color: '#60736f' }}>
                Tiến độ: {r.timing ?? '—'} · Chất lượng: {r.quality ?? '—'} · Điểm: {score} / 100
              </div>
            </div>
          );
        },
      },
      ...(readOnly
        ? []
        : [
            {
              colId: 'actions',
              headerName: 'Thao tác',
              width: me?.role === 'admin' ? 160 : 105,
              sortable: false,
              cellRenderer: (p: { data?: TaskRecord }) => {
                const r = p.data;
                if (!r) return null;
                return (
                  <Space size={6}>
                    <Button size="small" onClick={() => setEditing({ open: true, record: r })}>
                      Chi tiết
                    </Button>
                    {me?.role === 'admin' && (
                      <Button size="small" danger onClick={() => handleDeleteTask(r)}>
                        Xóa
                      </Button>
                    )}
                  </Space>
                );
              },
            } as ColDef<TaskRecord>,
          ]),
    ],
    [allUsers, readOnly, me?.role],
  );

  if (!me || !data) return null;

  return (
    <>
      <div className="toolbar-bar">
        <Input
          allowClear
          placeholder="Tìm nội dung, người phụ trách hoặc ban…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 280 }}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={statusOptions}
          style={{ width: 210 }}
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
        <ReportExportBar kind="tasks" showDateFilter />
        <Button icon={<DownloadOutlined />} href={apiUrl('task-import-template.xlsx')}>
          Tải mẫu Excel
        </Button>
        <Button icon={<UploadOutlined />} onClick={() => fileRef.current?.click()}>
          Nhập Excel hàng loạt
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportFile(f);
            e.target.value = '';
          }}
        />
      </div>

      <section className="ttb-panel">
        <TtbGrid<TaskRecord>
          rowData={rows}
          columnDefs={colDefs}
          getRowId={(r) => r.id}
          onRowClick={readOnly ? undefined : (r) => setEditing({ open: true, record: r })}
          height={560}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          {rows.length} bản ghi · Bấm dòng hoặc nhấn Enter để mở chi tiết · Bôi đen + Ctrl+C để sao chép
        </Typography.Text>
      </section>

      <TaskEditorModal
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
