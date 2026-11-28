import { Alert, Button, Form, Input, Modal, Select, Space, Typography, App } from 'antd';
import { useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import { ROLE_NAMES } from '../../shared/utils/ttb';

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export function CreateUserModal({ open, onClose, onSuccess }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleFinish = async (values: {
    id: string;
    name: string;
    role: string;
    dept: string;
    password: string;
  }) => {
    setError(null);
    setSaving(true);
    try {
      await apiRequest('users', values);
      form.resetFields();
      await onSuccess();
      message.success('Đã cấp tài khoản. Bàn giao mật khẩu riêng.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tạo được tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Cấp tài khoản cá nhân"
      onCancel={onClose}
      footer={null}
      destroyOnClose
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 14 }} />}
      <Form
        form={form}
        layout="vertical"
        initialValues={{ role: 'staff' }}
        onFinish={handleFinish}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item
            label="Tên đăng nhập không dấu"
            name="id"
            rules={[{ required: true, message: 'Nhập tên đăng nhập' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item label="Họ tên" name="name" rules={[{ required: true, message: 'Nhập họ tên' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Vai trò" name="role">
            <Select
              options={Object.entries(ROLE_NAMES).map(([value, label]) => ({ value, label }))}
            />
          </Form.Item>
          <Form.Item label="Ban / đơn vị (khớp tên dùng trong công việc)" name="dept">
            <Input />
          </Form.Item>
        </div>
        <Form.Item
          label="Mật khẩu tạm (tối thiểu 4 ký tự)"
          name="password"
          rules={[
            { required: true, message: 'Nhập mật khẩu tạm' },
            { min: 4, message: 'Mật khẩu tạm cần ít nhất 4 ký tự.' },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
          Cấp riêng từng người; bắt buộc đổi mật khẩu lần đầu. Không dùng chung tài khoản.
        </Typography.Paragraph>
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          <Button type="primary" htmlType="submit" loading={saving}>
            Cấp tài khoản
          </Button>
        </Space>
      </Form>
    </Modal>
  );
}
