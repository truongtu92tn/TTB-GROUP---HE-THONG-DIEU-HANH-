import { Alert, App, Button, Input, Modal, Select, Space } from 'antd';
import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import type { AppStateData, AppUser, DecisionRecord } from '../../shared/types/ttb';
import { STATUS_LABELS } from '../../shared/utils/ttb';

interface Props {
  open: boolean;
  record: DecisionRecord | null;
  me: AppUser;
  data: AppStateData;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DecisionModal({ open, record: old, me, data, onClose, onSaved }: Props) {
  const { message } = App.useApp();
  const [title, setTitle] = useState('');
  const [approver, setApprover] = useState('');
  const [owner, setOwner] = useState('');
  const [dept, setDept] = useState('');
  const [due, setDue] = useState('');
  const [executionDue, setExecutionDue] = useState('');
  const [status, setStatus] = useState('pending');
  const [proposal, setProposal] = useState('');
  const [result, setResult] = useState('');
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(old?.title || '');
    setApprover(old?.approver || '');
    setOwner(old?.owner || me.id);
    setDept(old?.dept || me.dept || '');
    setDue(old?.due || '');
    setExecutionDue(old?.execution_due || '');
    setStatus(old?.status || 'pending');
    setProposal(old?.proposal || '');
    setResult(old?.result || '');
    setEvidence(old?.evidence || '');
    setReason('');
    setError(null);
  }, [open, old, me]);

  const userOptions = [
    { value: '', label: 'Chọn nhân sự' },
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
    setSaving(true);
    try {
      await apiRequest('save', {
        kind: 'decisions',
        record: {
          ...(old || {}),
          title: title.trim(),
          approver,
          owner,
          dept,
          due,
          execution_due: executionDue,
          status,
          proposal,
          result,
          evidence,
          ...(reason ? { reason } : {}),
        },
        revision: old?._rev,
      });
      await onSaved();
      message.success('Đã lưu.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được quyết định.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`${old ? 'Cập nhật' : 'Tạo mới'} · Nhật ký quyết định`}
      width={780}
      footer={null}
      destroyOnClose
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>Tên đề xuất / quyết định</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Người có thẩm quyền quyết định</label>
          <Select
            style={{ width: '100%' }}
            showSearch
            optionFilterProp="label"
            value={approver}
            options={userOptions}
            onChange={setApprover}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Người thực hiện sau quyết định</label>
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
          <label style={{ fontSize: 12, color: '#60736f' }}>Ban đề xuất</label>
          <Input value={dept} onChange={(e) => setDept(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Trạng thái</label>
          <Select
            style={{ width: '100%' }}
            value={status}
            options={['pending', 'approved', 'rejected', 'closed'].map((x) => ({
              value: x,
              label: STATUS_LABELS[x],
            }))}
            onChange={setStatus}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Hạn cần quyết định theo giờ Việt Nam</label>
          <Input
            type="datetime-local"
            value={due ? due.slice(0, 16) : ''}
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: 12, color: '#60736f' }}>Hạn thực hiện sau quyết định</label>
          <Input
            type="datetime-local"
            value={executionDue ? executionDue.slice(0, 16) : ''}
            onChange={(e) => setExecutionDue(e.target.value)}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>
            Phương án đề xuất, ảnh hưởng và điều kiện
          </label>
          <Input.TextArea rows={2} value={proposal} onChange={(e) => setProposal(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>Nội dung quyết định / kết quả thực hiện</label>
          <Input.TextArea rows={2} value={result} onChange={(e) => setResult(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>
            Bằng chứng thực hiện để đóng quyết định
          </label>
          <Input value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 12, color: '#60736f' }}>Lý do cập nhật</label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>

      {error && <Alert type="error" showIcon message={error} style={{ marginTop: 12 }} />}

      <Space style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <Button onClick={onClose}>Đóng</Button>
        <Button type="primary" loading={saving} onClick={() => void handleSave()}>
          Lưu cập nhật
        </Button>
      </Space>
    </Modal>
  );
}
