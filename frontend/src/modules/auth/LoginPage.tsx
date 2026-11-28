import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ApiError, BASE_PATH } from '../../shared/api/client';
import { useAuth } from '../../shared/auth/AuthContext';

interface LoginValues {
  username: string;
  password: string;
}

export function LoginPage() {
  const { auth, login } = useAuth();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (auth.status === 'authenticated') {
    const from = (location.state as { from?: string } | null)?.from || '/';
    return <Navigate to={from} replace />;
  }

  const onFinish = async (values: LoginValues) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(values.username.trim(), values.password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không kết nối được máy chủ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <Card className="login-card">
        <div style={{ marginBottom: 14 }}>
          <img
            src={`${BASE_PATH}/logo-ttb.png`}
            alt="TTB Group"
            style={{ maxWidth: 160, height: 'auto', display: 'block', marginBottom: 10 }}
          />
          <div className="eyebrow">TTBGROUP • HỆ THỐNG ĐIỀU HÀNH</div>
          <Typography.Title level={3} style={{ margin: '6px 0 4px', color: '#193431' }}>
            Đăng nhập điều hành
          </Typography.Title>
          <Typography.Text type="secondary">
            Dùng tài khoản riêng được quản trị cấp. Tài khoản lần đầu phải đổi mật khẩu.
          </Typography.Text>
        </div>

        {error && (
          <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} role="alert" />
        )}

        <Form<LoginValues> layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item
            label="Tài khoản"
            name="username"
            rules={[{ required: true, message: 'Vui lòng nhập tài khoản' }]}
          >
            <Input autoComplete="username" autoFocus />
          </Form.Item>
          <Form.Item
            label="Mật khẩu"
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Đăng nhập
          </Button>
        </Form>
      </Card>
    </div>
  );
}
