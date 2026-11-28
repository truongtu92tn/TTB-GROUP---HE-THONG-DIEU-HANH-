import { PlusOutlined } from '@ant-design/icons';
import { Alert, App, Button, Input, Modal, Space, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { PersonnelRecord } from '../../shared/types/ttb';
import { isReadOnlyRole } from '../../shared/utils/ttb';

export function PersonnelPage() {
  const { auth, refreshState } = useAuth();
  const { message } = App.useApp();
  const [query, setQuery] = useState('');
  const [viewing, setViewing] = useState<PersonnelRecord | null>(null);
  const [editing, setEditing] = useState<{ open: boolean; record: PersonnelRecord | null }>({
    open: false,
    record: null,
  });

  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [dept, setDept] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [duties, setDuties] = useState('');
  const [source, setSource] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const me = auth.status === 'authenticated' ? auth.user : null;
  const data = auth.status === 'authenticated' ? auth.data : null;
  const allPersonnel = data?.personnel ?? [];

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    if (!q) return allPersonnel;
    return allPersonnel.filter((x) =>
      [x.name, x.dept, x.position, x.duties].join(' ').toLocaleLowerCase('vi').includes(q),
    );
  }, [allPersonnel, query]);

  const readOnly = isReadOnlyRole(me?.role);
  const canEdit =
    !readOnly && ['chair', 'ceo', 'deputy', 'coordinator', 'admin'].includes(me?.role || '');

  const openEditor = (r: PersonnelRecord | null) => {
    setName(r?.name || '');
    setPosition(r?.position || '');
    setDept(r?.dept || '');
    setConfirmed(r?.confirmed || 'Chờ xác nhận');
    setDuties(r?.duties || '');
    setSource(r?.source || '');
    setReason('');
    setError(null);
    setEditing({ open: true, record: r });
  };

  const handleSave = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Cần nhập họ tên nhân sự.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('save', {
        kind: 'personnel',
        record: {
          ...(editing.record || {}),
          name: name.trim(),
          position,
          dept,
          confirmed,
          duties,
          source,
          ...(reason ? { reason } : {}),
        },
        revision: editing.record?._rev,
      });
      await refreshState();
      message.success('Đã lưu.');
      setEditing({ open: false, record: null });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được hồ sơ nhân sự.');
    } finally {
      setSaving(false);
    }
  };

  const colDefs = useMemo<ColDef<PersonnelRecord>[]>(
    () => [
      {
        field: 'name',
        headerName: 'Họ tên / Vị trí',
        flex: 1.2,
        minWidth: 200,
        cellRenderer: (p: { data?: PersonnelRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <strong>{r.name}</strong>
              <div>{r.position}</div>
              <div style={{ fontSize: 11, color: '#60736f' }}>{r.id}</div>
            </div>
          );
        },
      },
      { field: 'dept', headerName: 'Ban / Đơn vị', width: 200 },
      {
        field: 'duties',
        headerName: 'Phân công từ nguồn',
        flex: 2,
        minWidth: 280,
        valueGetter: (p) => String(p.data?.duties || '').slice(0, 180),
      },
      {
        headerName: 'Thao tác',
        width: canEdit ? 210 : 120,
        sortable: false,
        cellRenderer: (p: { data?: PersonnelRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <Space size={6}>
              <Button size="small" onClick={() => setViewing(r)}>
                Xem đầy đủ
              </Button>
              {canEdit && (
                <Button size="small" onClick={() => openEditor(r)}>
                  Cập nhật
                </Button>
              )}
            </Space>
          );
        },
      },
    ],
    [canEdit],
  );

  if (!me || !data) return null;

  return (
    <>
      <div className="toolbar-bar">
        <Input
          allowClear
          placeholder="Tìm tên, ban hoặc nhiệm vụ…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 280 }}
        />
        <ReportExportBar kind="personnel" />
        {canEdit && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor(null)}>
            Thêm nhân sự
          </Button>
        )}
      </div>

      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        {rows.length} hồ sơ trong phạm vi xem. Tên ban được chuẩn hóa để tìm kiếm; tên đơn vị gốc vẫn được lưu và cần lãnh đạo xác nhận cơ cấu.
      </Typography.Paragraph>

      <section className="ttb-panel">
        <TtbGrid<PersonnelRecord>
          rowData={rows}
          columnDefs={colDefs}
          getRowId={(r) => r.id}
          height={540}
        />
      </section>

      <Modal
        open={Boolean(viewing)}
        title={viewing?.name}
        onCancel={() => setViewing(null)}
        footer={[
          <Button key="close" onClick={() => setViewing(null)}>
            Đóng
          </Button>,
        ]}
        width={680}
      >
        {viewing && (
          <div>
            <p>
              <strong>{viewing.position}</strong> · {viewing.dept}
            </p>
            <p style={{ color: '#60736f' }}>
              Đơn vị ghi trong nguồn: {viewing.source_dept || viewing.dept}
            </p>
            <p style={{ color: '#60736f' }}>
              {viewing.source} · {viewing.confirmed}
            </p>
            <p style={{ whiteSpace: 'pre-wrap' }}>{viewing.duties}</p>
          </div>
        )}
      </Modal>

      <Modal
        open={editing.open}
        title={`${editing.record ? 'Cập nhật' : 'Tạo mới'} · Nhân sự & phân công`}
        onCancel={() => setEditing({ open: false, record: null })}
        footer={null}
        width={680}
        destroyOnClose
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={{ fontSize: 12, color: '#60736f' }}>Họ tên</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: '#60736f' }}>Vị trí</label>
            <Input value={position} onChange={(e) => setPosition(e.target.value)} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: '#60736f' }}>Ban / đơn vị</label>
            <Input value={dept} onChange={(e) => setDept(e.target.value)} />
          </div>
          <div>
            <label style={{ fontSize: 12, color: '#60736f' }}>Tình trạng đối chiếu</label>
            <Input value={confirmed} onChange={(e) => setConfirmed(e.target.value)} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: 12, color: '#60736f' }}>Nhiệm vụ được xác nhận</label>
            <Input.TextArea rows={4} value={duties} onChange={(e) => setDuties(e.target.value)} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: 12, color: '#60736f' }}>Nguồn và ngày xác nhận</label>
            <Input value={source} onChange={(e) => setSource(e.target.value)} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: 12, color: '#60736f' }}>Lý do cập nhật</label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        {error && <Alert type="error" showIcon message={error} style={{ marginTop: 12 }} />}
        <Space style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <Button onClick={() => setEditing({ open: false, record: null })}>Đóng</Button>
          <Button type="primary" loading={saving} onClick={() => void handleSave()}>
            Lưu cập nhật
          </Button>
        </Space>
      </Modal>
    </>
  );
}
