import { Button, Typography } from 'antd';
import { useState } from 'react';
import { useAuth } from '../../shared/auth/AuthContext';
import type { DecisionRecord, FinanceRecord, TaskRecord } from '../../shared/types/ttb';
import {
  canViewCash,
  formatDateTime,
  formatMoney,
  isDoneStatus,
  isLateRecord,
  isReadOnlyRole,
  userDisplayName,
} from '../../shared/utils/ttb';
import { AdminUsersPanel } from '../admin/AdminUsersPanel';
import { DecisionModal } from '../decisions/DecisionModal';
import { FinanceModal } from '../finance/FinanceModal';
import { TaskEditorModal } from '../tasks/TaskEditorModal';

export function OverviewPage() {
  const { auth, refreshState } = useAuth();
  const [editTask, setEditTask] = useState<TaskRecord | null>(null);
  const [editDecision, setEditDecision] = useState<DecisionRecord | null>(null);
  const [editFinance, setEditFinance] = useState<FinanceRecord | null>(null);

  if (auth.status !== 'authenticated') return null;
  const { user: me, data } = auth;

  if (me.role === 'admin') {
    return <AdminUsersPanel />;
  }

  const readOnly = isReadOnlyRole(me.role);
  const tasks = data.tasks;
  const p1Pending = tasks.filter((x) => x.priority === 'P1' && !isDoneStatus(x.status));
  const lateTasks = tasks.filter((x) => isLateRecord(x));
  const waitingDecisions = data.decisions.filter((x) => x.status === 'pending');
  const noOwnerCount = tasks.filter((x) => !x.owner).length;

  const focusTasks = tasks
    .filter((x) => !isDoneStatus(x.status))
    .sort(
      (a, b) =>
        (({ P1: 0, P2: 1, P3: 2 }[a.priority || ''] ?? 3) -
          ({ P1: 0, P2: 1, P3: 2 }[b.priority || ''] ?? 3)) ||
        String(a.due || '').localeCompare(String(b.due || '')),
    )
    .slice(0, 5);

  const upcomingFinance = data.finance
    .filter((x) => x.type === 'out' && x.status !== 'paid')
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(0, 6);

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi-card">
          <Typography.Text type="secondary">P1 chưa hoàn thành</Typography.Text>
          <div className="kpi-num alert">{p1Pending.length}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Cần kiểm tra theo thứ tự ưu tiên
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Công việc quá hạn</Typography.Text>
          <div className="kpi-num alert">{lateTasks.length}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Theo giờ Việt Nam
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Chờ quyết định</Typography.Text>
          <div className="kpi-num">{waitingDecisions.length}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Phân biệt duyệt và thực hiện xong
          </Typography.Text>
        </div>
        <div className="kpi-card">
          <Typography.Text type="secondary">Chưa giao người</Typography.Text>
          <div className={`kpi-num ${noOwnerCount > 0 ? 'alert' : ''}`}>{noOwnerCount}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Phải chốt trong cuộc họp
          </Typography.Text>
        </div>
      </div>

      <div className="ttb-split">
        <section className="ttb-panel">
          <Typography.Title level={4} style={{ marginTop: 0 }}>
            Việc trọng tâm cần xử lý
          </Typography.Title>
          {focusTasks.length === 0 ? (
            <Typography.Text type="secondary">Chưa có bản ghi trong phạm vi được xem.</Typography.Text>
          ) : (
            focusTasks.map((r) => (
              <div className="listrow" key={r.id}>
                <div>
                  <strong>{r.title}</strong>
                  <div style={{ fontSize: 12, color: '#60736f' }}>
                    {userDisplayName(data.users, r.executor || r.owner)} · {formatDateTime(r.due)}
                    {isLateRecord(r) ? <span className="risk-text"> · Quá hạn</span> : ''}
                  </div>
                </div>
                {!readOnly && (
                  <Button size="small" onClick={() => setEditTask(r)}>
                    Mở việc
                  </Button>
                )}
              </div>
            ))
          )}
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>
            Hiển thị tối đa 5 công việc chưa hoàn thành; ưu tiên P1 trước, sau đó P2/P3 và hạn gần nhất.
          </Typography.Paragraph>
        </section>

        <section className="ttb-panel">
          <Typography.Title level={4} style={{ marginTop: 0 }}>
            Quyết định còn chờ
          </Typography.Title>
          {waitingDecisions.length === 0 ? (
            <Typography.Text type="secondary">Chưa có bản ghi trong phạm vi được xem.</Typography.Text>
          ) : (
            waitingDecisions.slice(0, 5).map((r) => (
              <div className="listrow" key={r.id}>
                <div>
                  <strong>{r.title}</strong>
                  <div style={{ fontSize: 12, color: '#60736f' }}>
                    {userDisplayName(data.users, r.owner || r.approver)} · {formatDateTime(r.due)}
                  </div>
                </div>
                {!readOnly && (
                  <Button size="small" onClick={() => setEditDecision(r)}>
                    Mở việc
                  </Button>
                )}
              </div>
            ))
          )}
        </section>
      </div>

      <section className="ttb-panel">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Nghĩa vụ tài chính sắp đến hạn
        </Typography.Title>
        {!canViewCash(me.role) ? (
          <Typography.Text type="secondary">Tài khoản này không được xem số liệu tài chính.</Typography.Text>
        ) : data.finance.length === 0 ? (
          <Typography.Text type="secondary">
            Chưa có số liệu tài chính thực tế. Kế toán cần xác nhận số dư theo pháp nhân; Tài chính Đầu tư
            nhập kế hoạch 7 ngày và nghĩa vụ đến hạn. Không suy ra số dư bằng 0.
          </Typography.Text>
        ) : (
          upcomingFinance.map((r) => (
            <div className="listrow" key={r.id}>
              <div>
                <strong>{r.title}</strong>
                <div style={{ fontSize: 12, color: '#60736f' }}>
                  {r.entity} · {r.date} · {formatMoney(r.amount)}
                </div>
              </div>
              {!readOnly && (
                <Button size="small" onClick={() => setEditFinance(r)}>
                  Mở
                </Button>
              )}
            </div>
          ))
        )}
      </section>

      <TaskEditorModal
        open={Boolean(editTask)}
        record={editTask}
        me={me}
        data={data}
        onClose={() => setEditTask(null)}
        onSaved={refreshState}
      />

      <DecisionModal
        open={Boolean(editDecision)}
        record={editDecision}
        me={me}
        data={data}
        onClose={() => setEditDecision(null)}
        onSaved={refreshState}
      />

      <FinanceModal
        open={Boolean(editFinance)}
        record={editFinance}
        defaultEntity=""
        data={data}
        onClose={() => setEditFinance(null)}
        onSaved={refreshState}
      />
    </>
  );
}
