import { App, Button, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { PasswordModal } from '../modules/auth/PasswordModal';
import { CreateUserModal } from '../modules/admin/CreateUserModal';
import { BASE_PATH } from '../shared/api/client';
import { useAuth } from '../shared/auth/AuthContext';
import { canViewCash, isReadOnlyRole, ROLE_NAMES, todayVn } from '../shared/utils/ttb';

const NAV_ITEMS = [
  { path: '/', label: 'Tổng quan', key: 'overview' },
  { path: '/cong-viec', label: 'Công việc trọng tâm', key: 'tasks' },
  { path: '/cong-viec-da-nghiem-thu', label: 'Công việc đã nghiệm thu', key: 'acceptedTasks' },
  { path: '/dong-tien', label: 'Dòng tiền & nghĩa vụ', key: 'finance', cashOnly: true },
  { path: '/quyet-dinh', label: 'Nhật ký quyết định', key: 'decisions' },
  { path: '/kpi', label: 'Đánh giá KPI', key: 'kpi' },
  { path: '/nhan-su', label: 'Nhân sự & phân công', key: 'personnel' },
  { path: '/nhat-ky', label: 'Lịch sử thao tác', key: 'audit' },
];

const HANDOFF_SUBMENU = [
  { path: '/phoi-hop/active', view: 'active', label: 'Đang xử lý' },
  { path: '/phoi-hop/waiting', view: 'waiting', label: 'Chờ xác nhận' },
  { path: '/phoi-hop/closed', view: 'closed', label: 'Lịch sử đã đóng' },
];

export function OfficeShell() {
  const { auth, refreshState, logout } = useAuth();
  const { message } = App.useApp();
  const location = useLocation();
  const navigate = useNavigate();

  const [handoffExpanded, setHandoffExpanded] = useState(true);
  const [pwOpen, setPwOpen] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);

  if (auth.status === 'loading') {
    return <div className="page-center">Đang tải dữ liệu điều hành…</div>;
  }
  if (auth.status === 'anonymous') {
    return <Navigate to="/dang-nhap" replace state={{ from: location.pathname }} />;
  }

  const { user, data } = auth;
  const isCash = canViewCash(user.role);
  const isHandoffsRoute = location.pathname.startsWith('/phoi-hop');

  const pageTitle = (() => {
    if (location.pathname === '/phoi-hop/waiting') return 'Chờ xác nhận';
    if (location.pathname === '/phoi-hop/closed') return 'Lịch sử đã đóng';
    if (isHandoffsRoute) return 'Đang xử lý';
    return NAV_ITEMS.find((x) => x.path === location.pathname)?.label || 'Tổng quan';
  })();

  const handoffCounts = {
    active: data.handoffs.filter((x) => x.status !== 'closed').length,
    waiting: data.handoffs.filter((x) => x.status === 'waiting_close').length,
    closed: data.handoffs.filter((x) => x.status === 'closed').length,
  };

  const handleExportJson = () => {
    const content = {
      format: 'TTB-PILOT-1',
      exportedAt: new Date().toISOString(),
      mode: 'server-role-filtered',
      data,
    };
    const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TTB_du_lieu_${todayVn()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="ttb-layout">
      <aside className="ttb-sidebar">
        <div className="brand-image">
          <img className="brand-logo" alt="TTB Group" src={`${BASE_PATH}/logo-ttb.png`} />
        </div>
        <div className="side-caption">ĐIỀU HÀNH & DÒNG TIỀN</div>

        <nav className="ttb-nav" aria-label="Điều hướng chính">
          {NAV_ITEMS.filter((item) => !item.cashOnly || isCash).map((item) => {
            const active =
              item.path === '/' ? location.pathname === '/' : location.pathname === item.path;
            return (
              <button
                key={item.key}
                type="button"
                className={`ttb-nav-btn ${active ? 'active' : ''}`}
                onClick={() => navigate(item.path)}
              >
                <span>{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            className={`ttb-nav-btn parent ${isHandoffsRoute ? 'active' : ''}`}
            aria-expanded={handoffExpanded || isHandoffsRoute}
            onClick={() => setHandoffExpanded((prev) => (isHandoffsRoute ? true : !prev))}
          >
            <span>Phối hợp liên ban</span>
            <span>{handoffExpanded || isHandoffsRoute ? '▾' : '▸'}</span>
          </button>

          {(handoffExpanded || isHandoffsRoute) && (
            <div className="handoff-submenu">
              {HANDOFF_SUBMENU.map((sub) => {
                const active =
                  location.pathname === sub.path ||
                  (location.pathname === '/phoi-hop' && sub.view === 'active');
                const cnt = handoffCounts[sub.view as keyof typeof handoffCounts];
                return (
                  <button
                    key={sub.view}
                    type="button"
                    className={`ttb-nav-btn ${active ? 'active' : ''}`}
                    onClick={() => navigate(sub.path)}
                  >
                    <span>{sub.label}</span>
                    <span className="nav-count">{cnt}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className="side-footer">
          Triển khai từ 13.11.2026
          <br />
          Một việc • Một người chủ trì
          <br />
          Kết quả có kiểm chứng
        </div>
      </aside>

      <main className="ttb-main">
        <div className="topline">
          <div>
            <div className="eyebrow">TTBGROUP / {todayVn()}</div>
            <h1 className="page-title">{pageTitle}</h1>
            <Typography.Text type="secondary">
              Ưu tiên việc tạo tiền, nghĩa vụ đến hạn và quyết định cần chốt.
            </Typography.Text>
          </div>

          <div id="identity">
            <div style={{ fontWeight: 600, fontSize: 13 }}>{user.name}</div>
            <Space size={6} style={{ marginBottom: 6 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {ROLE_NAMES[user.role] || user.role}
              </Typography.Text>
              {isReadOnlyRole(user.role) && <Tag color="gold">Chế độ xem và giám sát</Tag>}
            </Space>
            <div>
              <Space size={6}>
                <Button size="small" onClick={() => setPwOpen(true)}>
                  Mật khẩu
                </Button>
                <Button
                  size="small"
                  onClick={async () => {
                    navigate('/', { replace: true });
                    await logout();
                  }}
                >
                  Thoát
                </Button>
              </Space>
            </div>
          </div>
        </div>

        {!isHandoffsRoute && (
          <div className="ttb-banner">
            <strong>HỆ THỐNG ĐIỀU HÀNH TTB GROUP (NODE.JS + MYSQL).</strong> Dữ liệu lưu tập trung trên máy
            chủ; áp dụng phân quyền theo tài khoản. Số liệu chưa xác minh không được coi là tiền đã có.
          </div>
        )}

        <Outlet />

        {!isHandoffsRoute && (
          <>
            <div className="toolbar-bar no-print">
              <Button
                onClick={async () => {
                  await refreshState();
                  message.success('Đã làm mới.');
                }}
              >
                Làm mới
              </Button>
              <Button onClick={handleExportJson}>Xuất dữ liệu JSON</Button>
              <Button onClick={() => window.print()}>In màn hình</Button>
              {user.role === 'admin' && (
                <Button type="primary" onClick={() => setUserModalOpen(true)}>
                  Cấp tài khoản
                </Button>
              )}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Nguồn khởi tạo: phân công nhân sự ngày 12/11/2026 và quy định triển khai ngày 13/11/2026. Có{' '}
              {data.personnel.length} hồ sơ nhân sự hiển thị theo quyền.
            </Typography.Text>
          </>
        )}
      </main>

      <PasswordModal
        open={pwOpen || Boolean(user.must_change)}
        forced={Boolean(user.must_change)}
        onClose={() => setPwOpen(false)}
        onSuccess={refreshState}
      />

      <CreateUserModal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        onSuccess={refreshState}
      />
    </div>
  );
}
