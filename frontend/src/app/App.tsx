import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LoginPage } from '../modules/auth/LoginPage';
import { OverviewPage } from '../modules/overview/OverviewPage';
import { BASE_PATH } from '../shared/api/client';
import { AuthProvider } from '../shared/auth/AuthContext';
import { OfficeShell } from './OfficeShell';

const TasksPage = lazy(() => import('../modules/tasks/TasksPage').then((m) => ({ default: m.TasksPage })));
const FinancePage = lazy(() =>
  import('../modules/finance/FinancePage').then((m) => ({ default: m.FinancePage })),
);
const HandoffsPage = lazy(() =>
  import('../modules/handoffs/HandoffsPage').then((m) => ({ default: m.HandoffsPage })),
);
const DecisionsPage = lazy(() =>
  import('../modules/decisions/DecisionsPage').then((m) => ({ default: m.DecisionsPage })),
);
const KpiPage = lazy(() => import('../modules/kpi/KpiPage').then((m) => ({ default: m.KpiPage })));
const PersonnelPage = lazy(() =>
  import('../modules/personnel/PersonnelPage').then((m) => ({ default: m.PersonnelPage })),
);
const AuditPage = lazy(() => import('../modules/audit/AuditPage').then((m) => ({ default: m.AuditPage })));

const wrap = (el: ReactNode) => (
  <Suspense fallback={<div className="page-center">Đang tải…</div>}>{el}</Suspense>
);

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});

// Giữ nguyên bộ màu thương hiệu TTB Group (--green: #127160, --ink: #193431, --line: #dce5df)
const ttbTheme = {
  token: {
    colorPrimary: '#127160',
    colorText: '#193431',
    colorBorder: '#dce5df',
    borderRadius: 8,
    fontSize: 14,
  },
};

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  render() {
    return this.state.error ? (
      <div className="page-center" role="alert">
        Đã xảy ra lỗi giao diện. Vui lòng tải lại trang để tiếp tục.
      </div>
    ) : (
      this.props.children
    );
  }
}

export function App() {
  return (
    <ErrorBoundary>
      <ConfigProvider locale={viVN} theme={ttbTheme}>
        <AntApp>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <BrowserRouter basename={BASE_PATH || '/'}>
                <Routes>
                  <Route path="/dang-nhap" element={<LoginPage />} />
                  <Route element={<OfficeShell />}>
                    <Route index element={<OverviewPage />} />
                    <Route path="cong-viec" element={wrap(<TasksPage acceptedOnly={false} />)} />
                    <Route
                      path="cong-viec-da-nghiem-thu"
                      element={wrap(<TasksPage acceptedOnly={true} />)}
                    />
                    <Route path="dong-tien" element={wrap(<FinancePage />)} />
                    <Route path="phoi-hop" element={<Navigate to="/phoi-hop/active" replace />} />
                    <Route path="phoi-hop/active" element={wrap(<HandoffsPage view="active" />)} />
                    <Route path="phoi-hop/waiting" element={wrap(<HandoffsPage view="waiting" />)} />
                    <Route path="phoi-hop/closed" element={wrap(<HandoffsPage view="closed" />)} />
                    <Route path="quyet-dinh" element={wrap(<DecisionsPage />)} />
                    <Route path="kpi" element={wrap(<KpiPage />)} />
                    <Route path="nhan-su" element={wrap(<PersonnelPage />)} />
                    <Route path="nhat-ky" element={wrap(<AuditPage />)} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </BrowserRouter>
            </AuthProvider>
          </QueryClientProvider>
        </AntApp>
      </ConfigProvider>
    </ErrorBoundary>
  );
}
