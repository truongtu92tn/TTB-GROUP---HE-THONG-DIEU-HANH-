import { Alert, Button, Form, Input, Modal, Space, Typography, App } from 'antd';
import { useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';

interface Props {
  open: boolean;
  forced?: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export function PasswordModal({ open, forced = false, onClose, onSuccess }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (values: { current: string; password: string }) => {
    setError(null);
    setSaving(true);
    try {
      await apiRequest('password', values);
      form.resetFields();
      await onSuccess();
      message.success('Đã đổi mật khẩu.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không đổi được mật khẩu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Đổi mật khẩu tài khoản"
      closable={!forced}
      maskClosable={!forced}
      onCancel={() => {
        if (!forced) onClose();
      }}
      footer={null}
      destroyOnClose
    >
      {forced && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 14 }}
          message="Tài khoản cần đổi mật khẩu lần đầu trước khi sử dụng hệ thống."
        />
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 14 }} />}
      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <Form.Item
          label="Mật khẩu hiện tại"
          name="current"
          rules={[{ required: true, message: 'Nhập mật khẩu hiện tại' }]}
        >
          <Input.Password autoComplete="current-password" />
        </Form.Item>
        <Form.Item
          label="Mật khẩu mới (tối thiểu 4 ký tự)"
          name="password"
          rules={[
            { required: true, message: 'Nhập mật khẩu mới' },
            { min: 4, message: 'Mật khẩu mới cần ít nhất 4 ký tự.' },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
          Mật khẩu mới phải có ít nhất 4 ký tự. Sau khi đổi, các phiên đăng nhập trên thiết bị khác sẽ tự kết thúc.
        </Typography.Paragraph>
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          {!forced && <Button onClick={onClose}>Đóng</Button>}
          <Button type="primary" htmlType="submit" loading={saving}>
            Đổi mật khẩu
          </Button>
        </Space>
      </Form>
    </Modal>
  );
}
