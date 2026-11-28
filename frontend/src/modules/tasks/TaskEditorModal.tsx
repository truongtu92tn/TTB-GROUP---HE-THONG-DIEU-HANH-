import { Alert, App, Button, Checkbox, Input, InputNumber, Modal, Select, Space, Tag, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest } from '../../shared/api/client';
import type { AppStateData, AppUser, TaskRecord, TaskTimelineStep } from '../../shared/types/ttb';
import {
  DEPT_SUPERVISOR_POS_REGEX,
  EXEC_POS_REGEX,
  PERIOD_OPTIONS,
  PRIORITY_OPTIONS,
  ROLE_NAMES,
  SENIOR_POS_REGEX,
  STATUS_LABELS,
  deptKey,
  userDisplayName,
} from '../../shared/utils/ttb';

interface Props {
  open: boolean;
  record: TaskRecord | null;
  me: AppUser;
  data: AppStateData;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const EMPTY_TIMELINE = (): TaskTimelineStep[] =>
  Array.from({ length: 5 }, () => ({ title: '', due: '', completed: false }));

export function TaskEditorModal({ open, record: old, me, data, onClose, onSaved }: Props) {
  const { message, modal } = App.useApp();

  const initialRecord = useMemo<TaskRecord>(() => {
    if (!old) {
      return {
        id: '',
        title: '',
        dept: me.dept || '',
        owner: me.id,
        executor: '',
        reviewer: '',
        priority: 'P2',
        due: '',
        expected: '',
        finance_link: '',
        period: 'week',
        status: 'pending',
        result: '',
        timeline: [],
        related_depts: [],
      };
    }
    if (!old.executor) {
      const validAssigner =
        old.assigned_by &&
        data.users.some((u) => u.id === old.assigned_by && u.active !== 0 && u.role !== 'admin');
      return {
        ...old,
        executor: old.owner || '',
        owner: validAssigner ? old.assigned_by : old.owner || '',
      };
    }
    return old;
  }, [old, me, data.users]);

  const [formState, setFormState] = useState<TaskRecord>(initialRecord);
  const [timelineRows, setTimelineRows] = useState<TaskTimelineStep[]>(EMPTY_TIMELINE);
  const [reason, setReason] = useState('');
  const [codePreview, setCodePreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormState(initialRecord);
    const steps = Array.isArray(initialRecord.timeline) ? initialRecord.timeline : [];
    setTimelineRows(
      Array.from({ length: 5 }, (_, i) => ({
        title: steps[i]?.title || '',
        due: steps[i]?.due || '',
        completed: Boolean(steps[i]?.completed),
        completed_by: steps[i]?.completed_by,
        completed_by_name: steps[i]?.completed_by_name,
        completed_at: steps[i]?.completed_at,
      })),
    );
    setReason('');
    setError(null);
  }, [open, initialRecord]);

  useEffect(() => {
    if (!open) return;
    if (formState.task_code) {
      setCodePreview(formState.task_code);
      return;
    }
    let cancelled = false;
    setCodePreview('Đang lấy mã…');
    apiRequest<{ task_code: string }>(`task-code-preview?dept=${encodeURIComponent(formState.dept || '')}`)
      .then((res) => {
        if (!cancelled) setCodePreview(res.task_code || 'Sẽ cấp khi lưu');
      })
      .catch(() => {
        if (!cancelled) setCodePreview('Sẽ cấp khi lưu');
      });
    return () => {
      cancelled = true;
    };
  }, [open, formState.task_code, formState.dept]);

  // Tính quyền theo đúng server.py & index.html
  const activeUsers = useMemo(
    () => data.users.filter((u) => u.active !== 0 && u.role !== 'admin'),
    [data.users],
  );

  const myPersonnelById = data.personnel.find((p) => String(p.id || '') === String(me.id || ''));
  const mySeniorByName = data.personnel.filter(
    (p) =>
      String(p.name || '').trim().toLocaleLowerCase('vi') === String(me.name || '').trim().toLocaleLowerCase('vi') &&
      SENIOR_POS_REGEX.test(p.position || ''),
  );
  const myPersonnel = myPersonnelById || (mySeniorByName.length === 1 ? mySeniorByName[0] : null);
  const effectivePosition = me.position || myPersonnel?.position || '';

  const isGlobalManager =
    ['admin', 'chair', 'ceo', 'deputy', 'coordinator'].includes(me.role) ||
    EXEC_POS_REGEX.test(effectivePosition);
  const isDeptSupervisor =
    (me.role === 'head' || DEPT_SUPERVISOR_POS_REGEX.test(effectivePosition)) &&
    Boolean(deptKey(me.dept)) &&
    deptKey(me.dept) === deptKey(formState.dept);

  const isExecutor = me.id === formState.executor;
  const isOwner = me.id === formState.owner;
  const isExecutionEditor = isExecutor || isOwner;
  const isAssigner = me.id === formState.assigned_by;
  const canCreateByPosition = !old && (SENIOR_POS_REGEX.test(effectivePosition) || me.role === 'head');

  const canReview =
    me.id === formState.reviewer ||
    ['chair', 'ceo', 'deputy'].includes(me.role) ||
    EXEC_POS_REGEX.test(effectivePosition);
  const canAssign = isGlobalManager || isAssigner || isOwner || canCreateByPosition;
  const canExecute = isGlobalManager || isDeptSupervisor || isExecutionEditor;

  const needReason =
    !old ||
    (!['admin', 'chair', 'ceo', 'deputy', 'head', 'coordinator'].includes(me.role) &&
      ![old.assigned_by, old.owner, old.executor].includes(me.id));

  const taskOwnerOptions = useMemo(
    () => [
      { value: '', label: 'Chọn người phụ trách' },
      ...(data.task_people || []).map((u) => ({
        value: u.id,
        label: `${u.name} · ${u.position || ''}`,
      })),
    ],
    [data.task_people],
  );

  const userOptions = useMemo(
    () => [
      { value: '', label: 'Chọn người thực hiện' },
      ...activeUsers.map((u) => ({ value: u.id, label: u.name })),
    ],
    [activeUsers],
  );

  const reviewerOptions = useMemo(
    () => [
      { value: '', label: 'Chọn người nghiệm thu' },
      ...activeUsers
        .filter((u) => ['chair', 'ceo', 'deputy', 'head'].includes(u.role) || SENIOR_POS_REGEX.test(u.position || ''))
        .map((u) => ({
          value: u.id,
          label: `${u.name} · ${u.position || ROLE_NAMES[u.role] || u.role}`,
        })),
    ],
    [activeUsers],
  );

  const relatedDeptNames = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...(data.personnel || []).map((x) => x.dept),
            ...(data.task_people || []).map((x) => x.dept),
            formState.dept,
            ...(formState.related_depts || []),
          ]
            .map((x) => String(x || '').trim())
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [data.personnel, data.task_people, formState.dept, formState.related_depts],
  );

  const wordCount = formState.title?.trim() ? formState.title.trim().split(/\s+/).length : 0;

  const computedScore = (() => {
    const t = formState.timing;
    const q = formState.quality;
    if (t !== '' && t !== undefined && t !== null && q !== '' && q !== undefined && q !== null) {
      const nt = Number(t);
      const nq = Number(q);
      if (Number.isFinite(nt) && Number.isFinite(nq)) return ((nt + nq) / 2).toFixed(1);
    }
    return '';
  })();

  const submitTask = async (
    mode: 'save' | 'send_review' | 'accept',
    overrideTimeline?: TaskTimelineStep[],
  ) => {
    setError(null);
    const tlSource = overrideTimeline ?? timelineRows;
    const mapped = tlSource.map((row) =>
      row.title.trim() || row.due || row.completed ? row : null,
    );
    const lastIdx = mapped.reduce((acc, row, idx) => (row ? idx : acc), -1);
    const timeline = mapped
      .slice(0, lastIdx + 1)
      .map((row) => row || { title: '', due: '', completed: false });

    const rec: TaskRecord = {
      ...formState,
      timeline,
      title: String(formState.title || '').trim() || 'Bản nháp chưa đặt tên',
      ...(needReason && reason ? { reason } : {}),
    };

    if (mode === 'send_review') rec.status = 'submitted';
    else if (mode === 'accept') rec.status = 'accepted';

    if (rec.title.trim().split(/\s+/).filter(Boolean).length > 10) {
      setError('Tên việc / nội dung không được vượt quá 10 từ.');
      return;
    }
    if (mode === 'send_review' && !String(rec.result || '').trim()) {
      setError('Trước khi gửi nghiệm thu, cần cập nhật kết quả thực tế.');
      return;
    }
    if (rec.status === 'accepted' && (mode === 'accept' || old?.status !== 'accepted')) {
      if (
        !String(rec.result || '').trim() ||
        rec.timing === '' ||
        rec.timing === undefined ||
        rec.timing === null ||
        rec.quality === '' ||
        rec.quality === undefined ||
        rec.quality === null ||
        !String(rec.review_note || '').trim()
      ) {
        setError('Để xác nhận nghiệm thu, cần kết quả, hai điểm đánh giá và nhận xét của người nghiệm thu.');
        return;
      }
      const nt = Number(rec.timing);
      const nq = Number(rec.quality);
      if (!Number.isFinite(nt) || !Number.isFinite(nq) || nt < 0 || nt > 100 || nq < 0 || nq > 100) {
        setError('Điểm tiến độ và điểm chất lượng phải từ 0 đến 100.');
        return;
      }
    }

    setSaving(true);
    try {
      await apiRequest('save', {
        kind: 'tasks',
        record: rec,
        revision: old?._rev,
      });
      await onSaved();
      message.success('Đã lưu.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được công việc.');
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteTimelineStep = (idx: number, checked: boolean) => {
    if (!checked) return;
    const step = timelineRows[idx];
    if (!step.title.trim() || !step.due) {
      message.warning('Cần nhập tên bước và hạn hoàn thành trước khi xác nhận.');
      return;
    }
    modal.confirm({
      title: `Xác nhận đã hoàn thành bước B${idx + 1}?`,
      okText: 'Xác nhận',
      cancelText: 'Hủy',
      onOk: async () => {
        const next = timelineRows.map((row, i) => (i === idx ? { ...row, completed: true } : row));
        setTimelineRows(next);
        await submitTask('save', next);
      },
    });
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`${old ? 'Cập nhật' : 'Tạo mới'} · Công việc trọng tâm`}
      width="96vw"
      style={{ maxWidth: 1700, top: 20 }}
      footer={null}
      destroyOnClose
    >
      <div className="task-zones-grid">
        {/* VÙNG 1 · GIAO VIỆC */}
        <section className={`task-zone-box ${!canAssign ? 'readonly' : ''}`}>
          <h3 className="task-zone-title">
            <span className="stepno">1</span> VÙNG 1 · GIAO VIỆC
          </h3>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
            Xác định nội dung, người chịu trách nhiệm, người thực hiện, sản phẩm và thời hạn.
          </Typography.Paragraph>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Tên việc / nội dung (không quá 10 từ)</label>
              <Input
                value={formState.title}
                disabled={!canAssign}
                onChange={(e) => {
                  const words = e.target.value.trim() ? e.target.value.trim().split(/\s+/) : [];
                  const val = words.length > 10 ? words.slice(0, 10).join(' ') : e.target.value;
                  setFormState((s) => ({ ...s, title: val }));
                }}
              />
              <span style={{ fontSize: 11, color: '#60736f' }}>{wordCount}/10 từ</span>
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Mã công việc</label>
              <Input value={codePreview} readOnly />
              <span style={{ fontSize: 11, color: '#60736f' }}>
                Mã được hệ thống giữ và xác nhận khi lưu.
              </span>
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>
                Người phụ trách (từ cấp Phó ban trở lên)
              </label>
              <Select
                style={{ width: '100%' }}
                showSearch
                optionFilterProp="label"
                disabled={!canAssign}
                value={formState.owner || ''}
                options={taskOwnerOptions}
                onChange={(val) => {
                  const p = data.task_people.find((x) => x.id === val);
                  setFormState((s) => ({ ...s, owner: val, dept: p?.dept || s.dept }));
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Ban / đơn vị</label>
              <Input value={formState.dept || ''} readOnly />
              <span style={{ fontSize: 11, color: '#60736f' }}>Tự động lấy theo Người phụ trách.</span>
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Người thực hiện</label>
              <Select
                style={{ width: '100%' }}
                showSearch
                optionFilterProp="label"
                disabled={!canAssign}
                value={formState.executor || ''}
                options={userOptions}
                onChange={(val) => setFormState((s) => ({ ...s, executor: val }))}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Người nghiệm thu</label>
              {canAssign ? (
                <Select
                  style={{ width: '100%' }}
                  showSearch
                  optionFilterProp="label"
                  value={formState.reviewer || ''}
                  options={reviewerOptions}
                  onChange={(val) => setFormState((s) => ({ ...s, reviewer: val }))}
                />
              ) : (
                <Input value={userDisplayName(data.users, formState.reviewer) || 'Chưa xác định'} readOnly />
              )}
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Ưu tiên</label>
              <Select
                style={{ width: '100%' }}
                disabled={!canAssign}
                value={formState.priority || 'P2'}
                options={PRIORITY_OPTIONS}
                onChange={(val) => setFormState((s) => ({ ...s, priority: val }))}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Hạn theo giờ Việt Nam</label>
              <Input
                type="datetime-local"
                disabled={!canAssign}
                value={formState.due ? formState.due.slice(0, 16) : ''}
                onChange={(e) => setFormState((s) => ({ ...s, due: e.target.value }))}
              />
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 12, color: '#60736f' }}>Sản phẩm và tiêu chuẩn phải đạt</label>
              <Input.TextArea
                rows={3}
                disabled={!canAssign}
                value={formState.expected || ''}
                onChange={(e) => setFormState((s) => ({ ...s, expected: e.target.value }))}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Khoản thu / nghĩa vụ liên quan</label>
              <Input
                disabled={!canAssign}
                value={formState.finance_link || ''}
                onChange={(e) => setFormState((s) => ({ ...s, finance_link: e.target.value }))}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Kỳ đánh giá</label>
              <Select
                style={{ width: '100%' }}
                disabled={!canAssign}
                value={formState.period || 'week'}
                options={PERIOD_OPTIONS}
                onChange={(val) => setFormState((s) => ({ ...s, period: val }))}
              />
            </div>
          </div>
        </section>

        {/* VÙNG 2 · THỰC HIỆN CÔNG VIỆC */}
        <section className={`task-zone-box ${!canExecute ? 'readonly' : ''}`}>
          <h3 className="task-zone-title">
            <span className="stepno">2</span> VÙNG 2 · THỰC HIỆN CÔNG VIỆC
          </h3>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 10 }}>
            Cập nhật kết quả và theo dõi tối đa 5 bước Timeline. Khi hoàn thành bước nào, nhấn xác nhận tại bước đó.
          </Typography.Paragraph>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>Trạng thái thực hiện</label>
              <Select
                style={{ width: '100%' }}
                disabled={!canExecute}
                value={formState.status || 'pending'}
                options={[
                  { value: 'pending', label: STATUS_LABELS.pending },
                  { value: 'doing', label: STATUS_LABELS.doing },
                  { value: 'submitted', label: STATUS_LABELS.submitted },
                  { value: 'blocked', label: STATUS_LABELS.blocked },
                ]}
                onChange={(val) => setFormState((s) => ({ ...s, status: val }))}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f' }}>
                Mô tả công việc / nội dung đang thực hiện
              </label>
              <Input.TextArea
                rows={3}
                disabled={!canExecute}
                value={formState.result || ''}
                onChange={(e) => setFormState((s) => ({ ...s, result: e.target.value }))}
              />
            </div>

            <div>
              <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 4 }}>
                TIMELINE TIẾN ĐỘ · TỐI ĐA 5 BƯỚC
              </div>
              {timelineRows.map((step, i) => {
                const locked = Boolean(step.completed) || !canExecute;
                return (
                  <div
                    key={i}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '30px 1fr 122px 115px',
                      gap: 6,
                      alignItems: 'center',
                      padding: '4px 0',
                      borderTop: '1px solid #dce5df',
                    }}
                  >
                    <strong style={{ fontSize: 12 }}>B{i + 1}</strong>
                    <Input
                      size="small"
                      maxLength={120}
                      placeholder={`Tên bước ${i + 1}`}
                      value={step.title}
                      readOnly={locked}
                      onChange={(e) =>
                        setTimelineRows((prev) =>
                          prev.map((row, idx) => (idx === i ? { ...row, title: e.target.value } : row)),
                        )
                      }
                    />
                    <Input
                      size="small"
                      type="date"
                      value={step.due}
                      readOnly={locked}
                      onChange={(e) =>
                        setTimelineRows((prev) =>
                          prev.map((row, idx) => (idx === i ? { ...row, due: e.target.value } : row)),
                        )
                      }
                    />
                    <div>
                      {step.completed ? (
                        <Tag color="green" style={{ margin: 0 }}>
                          Đã xong
                        </Tag>
                      ) : (
                        <Checkbox
                          disabled={!isExecutionEditor}
                          checked={false}
                          onChange={(e) => handleCompleteTimelineStep(i, e.target.checked)}
                        >
                          <span style={{ fontSize: 11 }}>Xong</span>
                        </Checkbox>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label style={{ fontSize: 12, color: '#60736f', display: 'block', marginBottom: 4 }}>
                Ban liên quan ({(formState.related_depts || []).length} đã chọn)
              </label>
              <Checkbox.Group
                disabled={!canExecute}
                value={formState.related_depts || []}
                onChange={(vals) => setFormState((s) => ({ ...s, related_depts: vals as string[] }))}
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}
              >
                {relatedDeptNames.map((d) => (
                  <Checkbox key={d} value={d} style={{ marginInlineStart: 0, fontSize: 12 }}>
                    {d}
                  </Checkbox>
                ))}
              </Checkbox.Group>
            </div>
          </div>
        </section>

        {/* VÙNG 3 · NGHIỆM THU */}
        <section className={`task-zone-box ${!canReview ? 'readonly' : ''}`}>
          <h3 className="task-zone-title">
            <span className="stepno">3</span> VÙNG 3 · NGHIỆM THU
          </h3>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
            Có thể cập nhật các trường nghiệm thu và lưu từng phần; chỉ thao tác xác nhận nghiệm thu mới cần đủ điều kiện theo phân quyền.
          </Typography.Paragraph>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 12, color: '#60736f' }}>Người nghiệm thu</label>
              <Input
                value={userDisplayName(data.users, formState.reviewer) || 'Chưa xác định'}
                readOnly
              />
            </div>

            {canReview ? (
              <>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Khối lượng hoàn thành (%)</label>
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    max={100}
                    value={formState.completion === '' || formState.completion === undefined ? null : Number(formState.completion)}
                    onChange={(val) => setFormState((s) => ({ ...s, completion: val ?? '' }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Kết luận nghiệm thu</label>
                  <Select
                    data-testid="acceptance-status-select"
                    style={{ width: '100%' }}
                    value={formState.status || 'submitted'}
                    options={[
                      ...(formState.status === 'pending' || formState.status === 'blocked'
                        ? [{ value: formState.status, label: STATUS_LABELS[formState.status] }]
                        : []),
                      { value: 'submitted', label: 'Chờ nghiệm thu' },
                      { value: 'accepted', label: 'Đạt – xác nhận hoàn thành' },
                      {
                        value: 'doing',
                        label:
                          old?.status === 'submitted' || old?.status === 'accepted'
                            ? 'Không đạt – trả lại thực hiện'
                            : STATUS_LABELS.doing,
                      },
                    ]}
                    onChange={(val) => setFormState((s) => ({ ...s, status: val }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Điểm tiến độ (0–100)</label>
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    max={100}
                    value={formState.timing === '' || formState.timing === undefined ? null : Number(formState.timing)}
                    onChange={(val) => setFormState((s) => ({ ...s, timing: val ?? '' }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Điểm chất lượng (0–100)</label>
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    max={100}
                    value={formState.quality === '' || formState.quality === undefined ? null : Number(formState.quality)}
                    onChange={(val) => setFormState((s) => ({ ...s, quality: val ?? '' }))}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Điểm công việc (tự động tính)</label>
                  <Input value={computedScore} readOnly />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Nhận xét của người nghiệm thu</label>
                  <Input.TextArea
                    rows={3}
                    value={formState.review_note || ''}
                    onChange={(e) => setFormState((s) => ({ ...s, review_note: e.target.value }))}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Khối lượng hoàn thành (%)</label>
                  <Input value={String(formState.completion ?? '')} readOnly />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#60736f' }}>Điểm nghiệm thu</label>
                  <Input
                    value={
                      formState.status === 'accepted'
                        ? `${formState.work_score ?? '—'}/100`
                        : 'Chưa nghiệm thu'
                    }
                    readOnly
                  />
                </div>
              </>
            )}

            {needReason && (
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: 12, color: '#60736f' }}>
                  Lý do cập nhật / sửa nội dung giao việc
                </label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            )}
          </div>
        </section>
      </div>

      {error && <Alert type="error" showIcon message={error} style={{ marginTop: 12 }} />}

      <Space style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <Button onClick={onClose}>Đóng</Button>
        <Button type="primary" loading={saving} onClick={() => void submitTask('save')}>
          Lưu cập nhật
        </Button>
        {isExecutionEditor && formState.status !== 'submitted' && formState.status !== 'accepted' && (
          <Button loading={saving} onClick={() => void submitTask('send_review')}>
            Lưu và gửi nghiệm thu
          </Button>
        )}
        {canReview && formState.status !== 'accepted' && (
          <Button loading={saving} onClick={() => void submitTask('accept')}>
            Xác nhận nghiệm thu
          </Button>
        )}
      </Space>
    </Modal>
  );
}
