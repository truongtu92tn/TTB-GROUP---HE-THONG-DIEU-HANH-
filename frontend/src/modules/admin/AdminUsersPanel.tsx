import { App, Button, Input, Space, Tag, Typography } from 'antd';
import type { ColDef } from 'ag-grid-community';
import { useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import { useAuth } from '../../shared/auth/AuthContext';
import { TtbGrid } from '../../shared/grid/TtbGrid';
import type { AppUser } from '../../shared/types/ttb';
import { ROLE_NAMES } from '../../shared/utils/ttb';

export function AdminUsersPanel() {
  const { auth, refreshState } = useAuth();
  const { message, modal } = App.useApp();
  const [query, setQuery] = useState('');

  const usersList = auth.status === 'authenticated' ? auth.data.users : [];
  const meId = auth.status === 'authenticated' ? auth.user.id : '';

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    if (!q) return usersList;
    return usersList.filter((u) =>
      [u.id, u.name, u.dept, ROLE_NAMES[u.role] || u.role]
        .join(' ')
        .toLocaleLowerCase('vi')
        .includes(q),
    );
  }, [usersList, query]);

  const handleSyncUsers = async () => {
    try {
      const res = await apiRequest<{
        created: number;
        skipped: number;
        credential_file: string | null;
      }>('users/sync', {});
      await refreshState();
      message.success(
        `Đã đồng bộ ${res.created} tài khoản mới (bỏ qua ${res.skipped}).${
          res.credential_file ? ` File: ${res.credential_file}` : ''
        }`,
      );
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Đồng bộ thất bại.');
    }
  };

  const handleResetPassword = (targetId: string) => {
    modal.confirm({
      title: `Đặt lại mật khẩu tài khoản ${targetId}?`,
      content:
        'Mật khẩu mới sẽ là 1234. Người dùng sẽ bị đăng xuất khỏi tất cả thiết bị và bắt buộc đổi mật khẩu ngay lần đăng nhập tiếp theo.',
      okText: 'Đặt lại',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await apiRequest('users/reset-password', { id: targetId });
          message.success(`Đã reset mật khẩu tài khoản ${targetId} về 1234.`);
        } catch (err) {
          message.error(err instanceof ApiError ? err.message : 'Reset mật khẩu thất bại.');
        }
      },
    });
  };

  const handleDeactivate = (targetId: string) => {
    modal.confirm({
      title: `Khóa tài khoản ${targetId}?`,
      content: 'Tài khoản sẽ bị vô hiệu hóa và toàn bộ phiên đăng nhập sẽ kết thúc ngay.',
      okText: 'Khóa tài khoản',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await apiRequest('deactivate', { id: targetId });
          await refreshState();
          message.success(`Đã khóa tài khoản ${targetId}.`);
        } catch (err) {
          message.error(err instanceof ApiError ? err.message : 'Khóa tài khoản thất bại.');
        }
      },
    });
  };

  const colDefs = useMemo<ColDef<AppUser>[]>(
    () => [
      { field: 'id', headerName: 'Tài khoản', width: 140, pinned: 'left' },
      { field: 'name', headerName: 'Họ tên', flex: 1.2, minWidth: 180 },
      {
        headerName: 'Vai trò / Ban',
        flex: 1.4,
        minWidth: 220,
        valueGetter: (p) =>
          p.data ? `${ROLE_NAMES[p.data.role] || p.data.role} / ${p.data.dept || '—'}` : '',
      },
      {
        headerName: 'Trạng thái',
        width: 130,
        cellRenderer: (p: { data?: AppUser }) =>
          p.data?.active ? <Tag color="green">Hoạt động</Tag> : <Tag color="red">Đã khóa</Tag>,
      },
      {
        headerName: 'Thao tác',
        width: 250,
        sortable: false,
        cellRenderer: (p: { data?: AppUser }) => {
          const u = p.data;
          if (!u) return null;
          if (u.id === meId) return <Typography.Text type="secondary">Đang sử dụng</Typography.Text>;
          return (
            <Space size={6}>
              <Button size="small" onClick={() => handleResetPassword(u.id)}>
                Reset mật khẩu
              </Button>
              {u.active ? (
                <Button size="small" danger onClick={() => handleDeactivate(u.id)}>
                  Khóa tài khoản
                </Button>
              ) : null}
            </Space>
          );
        },
      },
    ],
    [meId],
  );

  if (auth.status !== 'authenticated') return null;

  return (
    <section className="ttb-panel">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 12,
        }}
      >
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            Quản trị tài khoản
          </Typography.Title>
          <Typography.Text type="secondary">
            Quản trị hệ thống chỉ quản lý tài khoản; CTHĐCV chỉ xem/giám sát. Cấp người dùng đúng chức danh và ban.
          </Typography.Text>
        </div>
        <Space wrap>
          <Input.Search
            allowClear
            placeholder="Tìm tài khoản, họ tên, ban…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: 250 }}
          />
          <Button onClick={handleSyncUsers}>Đồng bộ từ danh sách nhân sự</Button>
        </Space>
      </div>

      <TtbGrid<AppUser>
        rowData={filteredUsers}
        columnDefs={colDefs}
        getRowId={(r) => r.id}
        height={520}
      />
    </section>
  );
}
