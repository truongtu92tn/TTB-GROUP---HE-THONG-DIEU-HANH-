import { Alert, App, Button, Input, InputNumber, Modal, Select, Space, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import type { AppStateData, FinanceRecord } from '../../shared/types/ttb';
import { STATUS_LABELS, todayVn } from '../../shared/utils/ttb';

interface Props {
  open: boolean;
  record: FinanceRecord | null;
  defaultEntity: string;
  data: AppStateData;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function FinanceModal({ open, record: old, defaultEntity, data, onClose, onSaved }: Props) {
  const { message } = App.useApp();
  const [title, setTitle] = useState('');
  const [entity, setEntity] = useState('');
  const [type, setType] = useState<'opening' | 'in' | 'out'>('in');
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayVn());
  const [owner, setOwner] = useState('');
  const [status, setStatus] = useState('pending');
  const [condition, setCondition] = useState('');
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(old?.title || '');
    setEntity(old?.entity || defaultEntity || '');
    setType((old?.type as 'opening' | 'in' | 'out') || 'in');
    setAmount(old?.amount ?? null);
    setDate(old?.date || todayVn());
    setOwner(old?.owner || '');
    setStatus(old?.status || 'pending');
    setCondition(old?.condition || '');
    setEvidence(old?.evidence || '');
    setReason('');
    setError(null);
  }, [open, old, defaultEntity]);

  const userOptions = [
    { value: '', label: 'Chọn người phụ trách' },
    ...data.users
      .filter((u) => u.active !== 0 && u.role !== 'admin')
      .map((u) => ({ value: u.id, label: u.name })),
  ];

  const handleSave = async () => {
    setError(null);
    if (!title.trim()) {
      setError('Cần nhập tên hoặc nội dung.');
      return;
    }
    if (amount === null || !Number.isSafeInteger(amount) || amount < 0) {
      setError('Cần pháp nhân, ngày và số tiền VND nguyên hợp lệ.');
      return;
    }
    if (!entity.trim() || !date) {
      setError('Cần pháp nhân, ngày và số tiền VND nguyên hợp lệ.');
      return;
    }
    if (type === 'opening' && status !== 'verified') {
      setError('Số dư gốc cần trạng thái Đã xác nhận số dư.');
      return;
    }
    if (type === 'in' && !['pending', 'uncertain', 'received'].includes(status)) {
      setError('Khoản thu dùng trạng thái chờ, chưa chắc chắn hoặc thực thu.');
      return;
    }
    if (type === 'out' && !['pending', 'paid'].includes(status)) {
      setError('Khoản chi dùng trạng thái chờ hoặc đã chi.');
      return;
    }
    if (['verified', 'received', 'paid'].includes(status) && !evidence.trim()) {
      setError('Cần căn cứ xác nhận tiền thực tế.');
      return;
    }

    setSaving(true);
    try {
      await apiRequest('save', {
        kind: 'finance',
        record: {
          ...(old || {}),
          title: title.trim(),
          entity: entity.trim(),
          type,
          amount,
          date,
          owner,
          status,
          condition,
          evidence,
          ...(reason ? { reason } : {}),
        },
        revision: old?._rev,
      });
      await onSaved();
      message.success('Đã lưu.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được khoản tiền.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`${old ? 'Cập nhật' : 'Tạo mới'} · Dòng tiền & nghĩa vụ`}
      width={760}
      footer={null}
      destroyOnClose
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>Nội dung khoản tiền / nghĩa vụ</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Pháp nhân (ghi tên thống nhất)</label>
          <Input value={entity} onChange={(e) => setEntity(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Loại khoản tiền</label>
          <Select
            style={{ width: '100%' }}
            value={type}
            onChange={(val) => setType(val)}
            options={[
              { value: 'in', label: 'Khoản thu' },
              { value: 'out', label: 'Khoản chi / nghĩa vụ' },
              { value: 'opening', label: 'Số dư gốc được phép dùng' },
            ]}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Số tiền VND (nhập số nguyên)</label>
          <InputNumber
            style={{ width: '100%' }}
            min={0}
            step={1000}
            value={amount}
            onChange={(v) => setAmount(v)}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Ngày số dư / dự kiến / thực tế</label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Người phụ trách</label>
          <Select
            style={{ width: '100%' }}
            showSearch
            optionFilterProp="label"
            value={owner}
            options={userOptions}
            onChange={setOwner}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Trạng thái xác nhận</label>
          <Select
            style={{ width: '100%' }}
            value={status}
            options={['pending', 'uncertain', 'verified', 'received', 'paid'].map((x) => ({
              value: x,
              label: STATUS_LABELS[x],
            }))}
            onChange={setStatus}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>
            Điều kiện, nguồn thu và ảnh hưởng nếu chậm
          </label>
          <Input.TextArea rows={2} value={condition} onChange={(e) => setCondition(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>
            Căn cứ xác nhận (bắt buộc với tiền thực tế)
          </label>
          <Input value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>Lý do cập nhật / điều chỉnh</label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>

      <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 10 }}>
        Khi khoản dự kiến thành thực tế, ngày ở trên phải là ngày tiền thực sự phát sinh. Số dư gốc là trước các giao dịch được nhập kể từ ngày gốc.
      </Typography.Paragraph>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 10 }} />}

      <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button onClick={onClose}>Đóng</Button>
        <Button type="primary" loading={saving} onClick={() => void handleSave()}>
          Lưu cập nhật
        </Button>
      </Space>
    </Modal>
  );
}
