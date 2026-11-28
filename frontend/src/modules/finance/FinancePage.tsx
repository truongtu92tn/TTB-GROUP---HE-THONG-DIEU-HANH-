import { PlusOutlined } from '@ant-design/icons';
import { Button, Select, Table, Tag, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import type { FinanceRecord } from '../../shared/types/ttb';
import {
  STATUS_LABELS,
  formatMoney,
  isReadOnlyRole,
  statusTagColor,
  todayVn,
} from '../../shared/utils/ttb';
import { FinanceModal } from './FinanceModal';

export function FinancePage() {
  const { auth, refreshState } = useAuth();
  const [selectedEntity, setSelectedEntity] = useState<string>('');
  const [editing, setEditing] = useState<{ open: boolean; record: FinanceRecord | null }>({
    open: false,
    record: null,
  });

  const me = auth.status === 'authenticated' ? auth.user : null;
  const data = auth.status === 'authenticated' ? auth.data : null;
  const financeRowsAll = data?.finance ?? [];

  const entities = useMemo(
    () => Array.from(new Set(financeRowsAll.map((x) => x.entity).filter(Boolean))),
    [financeRowsAll],
  );
  const currentEntity = entities.includes(selectedEntity) ? selectedEntity : entities[0] || '';

  const summary = useMemo(() => {
    const rows = financeRowsAll.filter((x) => x.entity === currentEntity);
    const opening = rows.find((x) => x.type === 'opening' && x.status === 'verified');
    const today = todayVn();
    if (!opening || opening.date > today) {
      return { known: false, actual: 0, rows };
    }
    let actual = Number(opening.amount);
    for (const x of rows) {
      if (x.date < opening.date || x.date > today) continue;
      if (x.type === 'in' && x.status === 'received') actual += Number(x.amount);
      if (x.type === 'out' && x.status === 'paid') actual -= Number(x.amount);
    }
    return { known: true, actual, rows };
  }, [financeRowsAll, currentEntity]);

  const forecastRows = useMemo(() => {
    if (!summary.known) return [];
    const today = todayVn();
    let conservative = summary.actual;
    let base = summary.actual;
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      const day = d.toISOString().slice(0, 10);
      const inDay = (x: FinanceRecord) => (i === 0 ? x.date <= day : x.date === day);
      const incoming = summary.rows
        .filter((x) => x.type === 'in' && x.status === 'pending' && inDay(x))
        .reduce((a, x) => a + Number(x.amount), 0);
      const outgoing = summary.rows
        .filter((x) => x.type === 'out' && x.status === 'pending' && inDay(x))
        .reduce((a, x) => a + Number(x.amount), 0);
      conservative -= outgoing;
      base += incoming - outgoing;
      out.push({ day, incoming, outgoing, conservative, base });
    }
    return out;
  }, [summary]);

  const sortedLedger = useMemo(
    () => summary.rows.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))),
    [summary.rows],
  );

  const readOnly = isReadOnlyRole(me?.role);

  const colDefs = useMemo<ColDef<FinanceRecord>[]>(
    () => [
      {
        field: 'title',
        headerName: 'Khoản tiền / Pháp nhân',
        flex: 1.8,
        minWidth: 230,
        cellRenderer: (p: { data?: FinanceRecord }) => {
          const r = p.data;
          if (!r) return null;
          return (
            <div style={{ lineHeight: 1.45, padding: '4px 0' }}>
              <strong>{r.title}</strong>
              <div style={{ fontSize: 12 }}>{r.entity}</div>
              {r.condition && <div style={{ fontSize: 11, color: '#60736f' }}>{r.condition}</div>}
            </div>
          );
        },
      },
      {
        field: 'type',
        headerName: 'Loại',
        width: 140,
        valueGetter: (p) =>
          ({ opening: 'Số dư gốc', in: 'Thu', out: 'Chi / nghĩa vụ' }[p.data?.type || ''] || ''),
      },
      {
        field: 'amount',
        headerName: 'Số tiền',
        width: 165,
        valueFormatter: (p) => formatMoney(p.value),
      },
      { field: 'date', headerName: 'Ngày', width: 120 },
      {
        field: 'status',
        headerName: 'Trạng thái',
        width: 160,
        cellRenderer: (p: { data?: FinanceRecord }) =>
          p.data ? (
            <Tag color={statusTagColor(p.data.status)}>
              {STATUS_LABELS[p.data.status] || p.data.status}
            </Tag>
          ) : null,
      },
      ...(readOnly
        ? []
        : [
            {
              headerName: '',
              width: 90,
              sortable: false,
              cellRenderer: (p: { data?: FinanceRecord }) =>
                p.data ? (
                  <Button size="small" onClick={() => setEditing({ open: true, record: p.data! })}>
                    Mở
                  </Button>
                ) : null,
            } as ColDef<FinanceRecord>,
          ]),
    ],
    [readOnly],
  );

  if (!me || !data) return null;

  const today = todayVn();
  const limitDate = new Date(`${today}T00:00:00Z`);
  limitDate.setUTCDate(limitDate.getUTCDate() + 3);
  const limitStr = limitDate.toISOString().slice(0, 10);
  const pendingOut = summary.rows.filter((x) => x.type === 'out' && x.status !== 'paid');
  const nearOut = pendingOut.filter((x) => x.date <= limitStr);
  const plannedIn = summary.rows.filter((x) => x.type === 'in' && x.status === 'pending');
  const uncertainIn = summary.rows.filter((x) => x.status === 'uncertain');

  return (
    <>
      <div className="toolbar-bar">
        <Select
          style={{ width: 250 }}
          placeholder="Chọn pháp nhân"
          value={currentEntity || undefined}
          onChange={setSelectedEntity}
          options={entities.map((n) => ({ value: n, label: n }))}
        />
        {!readOnly && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setEditing({ open: true, record: null })}
          >
            Nhập khoản tiền
          </Button>
        )}
        <ReportExportBar kind="finance" />
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <Typography.Text type="secondary">Tiền khả dụng đã xác nhận</Typography.Text>
          <div className="kpi-num">
            {summary.known ? formatMoney(summary.actual) : 'Chưa xác nhận'}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {currentEntity || 'Cần nhập pháp nhân'}
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Nghĩa vụ đến hạn trong 3 ngày</Typography.Text>
          <div className={`kpi-num ${nearOut.length > 0 ? 'alert' : ''}`}>
            {pendingOut.length
              ? formatMoney(nearOut.reduce((a, x) => a + Number(x.amount), 0))
              : 'Chưa cập nhật'}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Bao gồm khoản quá hạn, chưa thanh toán
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Khoản thu dự kiến có điều kiện</Typography.Text>
          <div className="kpi-num">{plannedIn.length}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Chưa phải tiền thực nhận
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Nguồn chưa chắc chắn</Typography.Text>
          <div className="kpi-num">{uncertainIn.length}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Loại khỏi dự báo cơ sở
          </Typography.Text>
        </div>
      </div>

      <section className="ttb-panel">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Dự báo 7 ngày theo pháp nhân
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
          Bắt đầu từ số dư thực tế đã xác nhận. Thu dự kiến còn điều kiện được tách riêng; nguồn chưa chắc chắn bị loại. Các khoản đến hạn trước hôm nay chưa xử lý được đưa vào ngày đầu.
        </Typography.Paragraph>
        {!summary.known ? (
          <Typography.Text type="secondary">
            Cần Kế toán xác nhận số dư gốc, ngày số dư và căn cứ trước khi tính.
          </Typography.Text>
        ) : (
          <Table
            rowKey="day"
            size="small"
            pagination={false}
            dataSource={forecastRows}
            columns={[
              { title: 'NGÀY', dataIndex: 'day' },
              { title: 'THU DỰ KIẾN CÓ ĐIỀU KIỆN', dataIndex: 'incoming', render: formatMoney },
              { title: 'CHI ĐẾN HẠN', dataIndex: 'outgoing', render: formatMoney },
              {
                title: 'SỐ DƯ NẾU THU CHƯA VỀ',
                dataIndex: 'conservative',
                render: (v: number) => (
                  <span className={v < 0 ? 'risk-text' : ''}>{formatMoney(v)}</span>
                ),
              },
              {
                title: 'SỐ DƯ NẾU THU ĐÚNG HẸN',
                dataIndex: 'base',
                render: (v: number) => (
                  <span className={v < 0 ? 'risk-text' : ''}>{formatMoney(v)}</span>
                ),
              },
            ]}
          />
        )}
      </section>

      <section className="ttb-panel">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Sổ khoản tiền và nghĩa vụ
        </Typography.Title>
        <TtbGrid<FinanceRecord>
          rowData={sortedLedger}
          columnDefs={colDefs}
          getRowId={(r) => r.id}
          onRowClick={readOnly ? undefined : (r) => setEditing({ open: true, record: r })}
          height={420}
        />
      </section>

      <FinanceModal
        open={editing.open}
        record={editing.record}
        defaultEntity={currentEntity}
        data={data}
        onClose={() => setEditing({ open: false, record: null })}
        onSaved={refreshState}
      />
    </>
  );
}
