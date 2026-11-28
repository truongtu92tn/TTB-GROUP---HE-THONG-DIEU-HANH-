import { Select, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import { ReportExportBar } from '../../shared/ui/ReportExportBar';
import { PERIOD_LABELS, userDisplayName } from '../../shared/utils/ttb';

interface KpiRow {
  personId: string;
  personName: string;
  count: number;
  accepted: number;
  pending: number;
  avgDisplay: string;
}

export function KpiPage() {
  const { auth } = useAuth();
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');

  const data = auth.status === 'authenticated' ? auth.data : null;
  const tasks = data?.tasks ?? [];
  const users = data?.users ?? [];

  const periods = useMemo(
    () => Array.from(new Set(tasks.map((x) => x.period).filter(Boolean))) as string[],
    [tasks],
  );
  const currentPeriod = periods.includes(selectedPeriod) ? selectedPeriod : periods[0] || '';

  const kpiRows = useMemo<KpiRow[]>(() => {
    if (!currentPeriod) return [];
    const grouped = new Map<string, { count: number; accepted: number; sum: number; pending: number }>();
    for (const r of tasks) {
      if (r.period !== currentPeriod) continue;
      const person = r.executor || r.owner || '';
      const entry = grouped.get(person) || { count: 0, accepted: 0, sum: 0, pending: 0 };
      entry.count++;
      if (r.status === 'accepted') {
        entry.accepted++;
        const score = Number(
          r.work_score ?? (Number(r.timing || 0) + Number(r.quality || 0)) / 2,
        );
        entry.sum += Number.isFinite(score) ? score : 0;
      } else {
        entry.pending++;
      }
      grouped.set(person, entry);
    }
    return Array.from(grouped.entries()).map(([id, a]) => ({
      personId: id || '(chua_giao)',
      personName: userDisplayName(users, id),
      count: a.count,
      accepted: a.accepted,
      pending: a.pending,
      avgDisplay: a.accepted ? `${(a.sum / a.accepted).toFixed(1)}/100` : '—',
    }));
  }, [tasks, users, currentPeriod]);

  const colDefs = useMemo<ColDef<KpiRow>[]>(
    () => [
      { field: 'personName', headerName: 'Người thực hiện', flex: 1.5, minWidth: 200 },
      { field: 'count', headerName: 'Tổng công việc', width: 150 },
      { field: 'accepted', headerName: 'Đã nghiệm thu', width: 150 },
      { field: 'pending', headerName: 'Chờ nghiệm thu', width: 150 },
      { field: 'avgDisplay', headerName: 'Điểm bình quân', width: 160 },
    ],
    [],
  );

  if (!data) return null;

  return (
    <>
      <div className="toolbar-bar">
        <Select
          style={{ width: 220 }}
          placeholder="Chọn kỳ đánh giá"
          value={currentPeriod || undefined}
          onChange={setSelectedPeriod}
          options={periods.map((p) => ({ value: p, label: PERIOD_LABELS[p] || p }))}
        />
        <ReportExportBar kind="kpi" />
      </div>

      <section className="ttb-panel">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Kết quả công việc theo kỳ
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
          Điểm bình quân = (Điểm tiến độ + Điểm chất lượng) / 2. Chỉ tính các công việc đã được nghiệm thu.
        </Typography.Paragraph>
        <TtbGrid<KpiRow>
          rowData={kpiRows}
          columnDefs={colDefs}
          getRowId={(r) => r.personId}
          height={520}
        />
      </section>
    </>
  );
}
