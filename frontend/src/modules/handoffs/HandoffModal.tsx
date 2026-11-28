import { Alert, App, Button, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import type { AppStateData, AppUser, HandoffParticipant, HandoffRecord } from '../../shared/types/ttb';
import { STATUS_LABELS, formatDateTime, userDisplayName } from '../../shared/utils/ttb';

interface Props {
  open: boolean;
  record: HandoffRecord | null;
  me: AppUser;
  data: AppStateData;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function HandoffModal({ open, record: old, me, data, onClose, onSaved }: Props) {
  const { message, modal } = App.useApp();
  const [taskId, setTaskId] = useState('');
  const [due, setDue] = useState('');
  const [requestText, setRequestText] = useState('');
  const [parts, setParts] = useState<HandoffParticipant[]>([]);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeUsers = useMemo(
    () => data.users.filter((u) => u.active !== 0 && u.role !== 'admin'),
    [data.users],
  );

  const depts = useMemo(
    () =>
      Array.from(
        new Set(
          [...activeUsers.map((x) => x.dept), ...data.personnel.map((x) => x.dept)]
            .map((x) => String(x || '').trim())
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [activeUsers, data.personnel],
  );

  useEffect(() => {
    if (!open) return;
    setTaskId(old?.task_id || '');
    setDue(old?.due || '');
    setRequestText(old?.request || '');
    const initialParts: HandoffParticipant[] = Array.isArray(old?.participants)
      ? old.participants
      : old?.receiver
        ? [
            {
              dept: old.dept || '',
              receiver: old.receiver,
              status: old.status === 'received' ? 'received' : 'sent',
              response: old.response || '',
              evidence: old.evidence || '',
            },
          ]
        : [];
    setParts(
      Array.from({ length: 3 }, (_, i) => ({
        dept: initialParts[i]?.dept || '',
        receiver: initialParts[i]?.receiver || '',
        status: initialParts[i]?.status || 'sent',
        response: initialParts[i]?.response || '',
        evidence: initialParts[i]?.evidence || '',
        received_at: initialParts[i]?.received_at,
        responded_at: initialParts[i]?.responded_at,
        responded_by: initialParts[i]?.responded_by,
      })),
    );
    setReason('');
    setError(null);
  }, [open, old]);

  const senderId = old?.sender || me.id;
  const isSender = senderId === me.id;
  const isClosed = Boolean(old && old.status === 'closed');
  const canEditParticipants = (!old || isSender) && !isClosed;

  const submitHandoff = async (closeNow = false) => {
    setError(null);
    const participants = parts
      .map((p) => {
        const dept = String(p.dept || '').trim();
        const receiver = String(p.receiver || '').trim();
        if (!dept && !receiver) return null;
        return { ...p, dept, receiver };
      })
      .filter((x): x is HandoffParticipant => x !== null);

    let nextStatus = old?.status || 'draft';
    if (closeNow) {
      nextStatus = 'closed';
    } else if (nextStatus !== 'closed') {
      const complete =
        Boolean(requestText.trim()) &&
        Boolean(due) &&
        participants.length > 0 &&
        participants.every((x) => x.dept && x.receiver);
      if (!complete) {
        nextStatus = old && old.status !== 'draft' ? old.status : 'draft';
      } else if (participants.every((x) => x.status === 'submitted')) {
        nextStatus = 'waiting_close';
      } else if (
        participants.some((x) => ['received', 'doing', 'missing', 'submitted', 'redo'].includes(x.status))
      ) {
        nextStatus = 'doing';
      } else {
        nextStatus = 'sent';
      }
    }

    const rec: HandoffRecord = {
      ...(old || {}),
      id: old?.id || '',
      sender: senderId,
      task_id: taskId,
      due,
      request: requestText,
      participants,
      status: nextStatus,
      title: requestText.trim().slice(0, 160) || 'Yêu cầu phối hợp',
      ...(reason ? { reason } : {}),
    };

    setSaving(true);
    try {
      await apiRequest('save', {
        kind: 'handoffs',
        record: rec,
        revision: old?._rev,
      });
      await onSaved();
      message.success('Đã lưu.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được phối hợp liên ban.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseWork = () => {
    modal.confirm({
      title: 'Xác nhận kết thúc công việc?',
      content:
        'Yêu cầu phối hợp sẽ chuyển sang Lịch sử đã đóng và không thể chỉnh sửa. Các phản hồi hiện có vẫn được lưu.',
      okText: 'Kết thúc công việc',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () => submitHandoff(true),
    });
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`${old ? 'Cập nhật' : 'Tạo mới'} · Phối hợp liên ban`}
      width="94vw"
      style={{ maxWidth: 1450, top: 20 }}
      footer={null}
      destroyOnClose
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section>
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            1. GỬI YÊU CẦU PHỐI HỢP
          </Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Người gửi</label>
              <Input value={userDisplayName(data.users, senderId)} readOnly />
            </div>
            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Mã công việc liên quan</label>
              <Input value={taskId} disabled={isClosed} onChange={(e) => setTaskId(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Hạn phản hồi theo giờ Việt Nam</label>
              <Input
                type="datetime-local"
                disabled={isClosed}
                value={due ? due.slice(0, 16) : ''}
                onChange={(e) => setDue(e.target.value)}
              />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 12, color: '#60736f' }}>
                Nội dung yêu cầu / sản phẩm cần bàn giao
              </label>
              <Input.TextArea
                rows={2}
                disabled={isClosed}
                value={requestText}
                onChange={(e) => setRequestText(e.target.value)}
              />
            </div>
          </div>
        </section>

        <section>
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            2. BAN PHỐI HỢP – TIẾP NHẬN VÀ THỰC HIỆN
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Có thể lưu nháp bất cứ lúc nào. Tối đa 03 ban; khi đủ nội dung, hạn và ít nhất một người nhận, hệ thống tự chuyển sang trạng thái đã gửi.
          </Typography.Paragraph>
          <div className="handoff-participants-grid">
            {parts.map((q, i) => {
              const own = q.receiver === me.id && !isClosed;
              const peopleForDept = activeUsers.filter((u) => !q.dept || u.dept === q.dept);
              return (
                <div className="handoff-card" key={i}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <strong>Ban phối hợp {i + 1}</strong>
                    {q.receiver && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {userDisplayName(data.users, q.receiver)}
                      </Typography.Text>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div>
                      <label style={{ fontSize: 11, color: '#60736f' }}>Ban / đơn vị</label>
                      <Select
                        size="small"
                        style={{ width: '100%' }}
                        disabled={!canEditParticipants}
                        value={q.dept}
                        options={[{ value: '', label: 'Chọn ban' }, ...depts.map((d) => ({ value: d, label: d }))]}
                        onChange={(val) => {
                          setParts((prev) =>
                            prev.map((row, idx) => {
                              if (idx !== i) return row;
                              const curUser = activeUsers.find((u) => u.id === row.receiver);
                              const keepReceiver = !val || curUser?.dept === val ? row.receiver : '';
                              return { ...row, dept: val, receiver: keepReceiver };
                            }),
                          );
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 11, color: '#60736f' }}>Người nhận</label>
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        style={{ width: '100%' }}
                        disabled={!canEditParticipants}
                        value={q.receiver}
                        options={[
                          { value: '', label: 'Chọn người nhận' },
                          ...peopleForDept.map((u) => ({
                            value: u.id,
                            label: `${u.name} · ${u.dept || ''}`,
                          })),
                        ]}
                        onChange={(val) =>
                          setParts((prev) =>
                            prev.map((row, idx) => (idx === i ? { ...row, receiver: val } : row)),
                          )
                        }
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 11, color: '#60736f' }}>Trạng thái xử lý</label>
                      <Select
                        size="small"
                        style={{ width: '100%' }}
                        disabled={!own}
                        value={q.status || 'sent'}
                        options={[
                          { value: 'sent', label: 'Chờ tiếp nhận' },
                          { value: 'received', label: 'Đã tiếp nhận' },
                          { value: 'missing', label: 'Yêu cầu bổ sung' },
                          { value: 'doing', label: 'Đang thực hiện' },
                          { value: 'submitted', label: 'Đã gửi kết quả' },
                        ]}
                        onChange={(val) =>
                          setParts((prev) =>
                            prev.map((row, idx) => (idx === i ? { ...row, status: val } : row)),
                          )
                        }
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 11, color: '#60736f' }}>Tài liệu / căn cứ</label>
                      <Input
                        size="small"
                        readOnly={!own}
                        value={q.evidence || ''}
                        onChange={(e) =>
                          setParts((prev) =>
                            prev.map((row, idx) => (idx === i ? { ...row, evidence: e.target.value } : row)),
                          )
                        }
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ fontSize: 11, color: '#60736f' }}>
                        Phản hồi và kết quả riêng của ban
                      </label>
                      <Input.TextArea
                        rows={2}
                        readOnly={!own}
                        value={q.response || ''}
                        onChange={(e) =>
                          setParts((prev) =>
                            prev.map((row, idx) => (idx === i ? { ...row, response: e.target.value } : row)),
                          )
                        }
                      />
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: '#60736f', marginTop: 6 }}>
                    {q.received_at ? `Tiếp nhận: ${formatDateTime(q.received_at)}` : ''}
                    {q.responded_at ? ` · Cập nhật: ${formatDateTime(q.responded_at)}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            3. XÁC NHẬN VÀ ĐÓNG VIỆC
          </Typography.Title>
          <Space wrap>
            <span>
              Trạng thái yêu cầu:{' '}
              <strong>{STATUS_LABELS[old?.status || 'draft'] || old?.status || 'Bản nháp'}</strong>
            </span>
            {old?.closed_at && <span>· Đóng lúc: {formatDateTime(old.closed_at)}</span>}
            {isClosed && <Tag color="green">Yêu cầu đã được khóa và lưu trong Lịch sử đã đóng.</Tag>}
          </Space>
          {!isClosed && (
            <div style={{ marginTop: 8 }}>
              <label style={{ fontSize: 12, color: '#60736f' }}>Lý do cập nhật</label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
        </section>

        {error && <Alert type="error" showIcon message={error} />}

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            {old && isSender && !isClosed && (
              <Button danger type="primary" loading={saving} onClick={handleCloseWork}>
                KẾT THÚC CÔNG VIỆC
              </Button>
            )}
          </div>
          <Space>
            <Button onClick={onClose}>Đóng</Button>
            <Button
              type="primary"
              disabled={isClosed}
              loading={saving}
              onClick={() => void submitHandoff(false)}
            >
              {isClosed ? 'Đã đóng' : 'Lưu nháp / cập nhật'}
            </Button>
          </Space>
        </div>
      </div>
    </Modal>
  );
}
