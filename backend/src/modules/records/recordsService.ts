import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { AuthUser } from '../../middleware/auth.js';
import { nowIso, todayVn } from '../../shared/crypto.js';
import {
  CASH,
  KINDS,
  MANAGERS,
  STATES,
  isDeptSupervisorPerson,
  isGlobalTaskManagerPerson,
  isTaskManagerPerson,
  normalizeDept,
  taskPrefix,
  type PersonLike,
} from '../../shared/dept.js';
import { badRequest, conflict } from '../../shared/errors.js';
import { writeAudit } from '../../db/mysql.js';

export type AnyRecord = Record<string, any>;

function parseValidIsoDate(val: string): Date {
  const s = String(val || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw badRequest(`Định dạng ngày không hợp lệ (${s}). Dùng YYYY-MM-DD.`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw badRequest(`Ngày không hợp lệ (${s}).`);
  }
  return dt;
}

function parseValidIsoDateTime(val: string): Date {
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return parseValidIsoDate(s);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (!m) throw badRequest(`Định dạng ngày giờ không hợp lệ (${s}).`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = Number(m[6] || 0);
  if (hh > 23 || mm > 59 || ss > 59) throw badRequest(`Giờ không hợp lệ (${s}).`);
  const dt = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw badRequest(`Ngày giờ không hợp lệ (${s}).`);
  }
  return dt;
}

export async function nextTaskCode(c: PoolConnection, dept: unknown, lockForUpdate = false): Promise<string> {
  const prefix = taskPrefix(dept);
  let highest = 0;
  const sql = lockForUpdate
    ? "SELECT payload FROM records WHERE kind = 'tasks' FOR UPDATE"
    : "SELECT payload FROM records WHERE kind = 'tasks'";
  const [rows] = await c.execute<RowDataPacket[]>(sql);
  for (const row of rows) {
    try {
      const code = String(JSON.parse(row.payload)?.task_code || '');
      if (code.startsWith(`${prefix}-`)) {
        const numPart = code.slice(prefix.length + 1);
        if (/^\d+$/.test(numPart)) {
          highest = Math.max(highest, Number(numPart));
        }
      }
    } catch {
      // ignore malformed payload
    }
  }
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
}

export async function personForId(c: PoolConnection, pid: unknown): Promise<PersonLike | null> {
  const idStr = String(pid ?? '');
  if (!idStr) return null;

  const [pRows] = await c.execute<RowDataPacket[]>(
    "SELECT payload FROM records WHERE kind = 'personnel' AND id = ?",
    [idStr],
  );
  if (pRows.length > 0) {
    return JSON.parse(pRows[0].payload) as PersonLike;
  }

  const [uRows] = await c.execute<RowDataPacket[]>(
    'SELECT id, name, dept, position, role FROM users WHERE id = ? AND active = 1',
    [idStr],
  );
  if (uRows.length === 0) return null;
  const person: PersonLike = {
    id: uRows[0].id,
    name: uRows[0].name,
    dept: uRows[0].dept,
    position: uRows[0].position,
    role: uRows[0].role,
  };

  if (!person.position || !person.dept) {
    const [allPersonnel] = await c.execute<RowDataPacket[]>(
      "SELECT id, payload FROM records WHERE kind = 'personnel'",
    );
    const targetName = String(person.name || '').trim().toLowerCase();
    const matches: PersonLike[] = [];
    for (const prow of allPersonnel) {
      const candidate = JSON.parse(prow.payload) as PersonLike;
      if (String(candidate.name || '').trim().toLowerCase() === targetName) {
        matches.push(candidate);
      }
    }
    if (matches.length === 1) {
      person.position = person.position || matches[0].position || '';
      person.dept = person.dept || matches[0].dept || '';
    }
  }
  return person;
}

export async function enrichUserFromPersonnel<T extends PersonLike>(c: PoolConnection, user: T): Promise<T> {
  const copy = { ...user };
  if (copy.position && copy.dept) return copy;

  const [personnelRows] = await c.execute<RowDataPacket[]>(
    "SELECT id, payload FROM records WHERE kind = 'personnel'",
  );
  let matched: PersonLike | null = null;
  for (const row of personnelRows) {
    const person = JSON.parse(row.payload) as PersonLike;
    if (String(person.id || row.id) === String(copy.id) || String(row.id) === String(copy.id)) {
      matched = person;
      break;
    }
  }
  if (!matched) {
    const targetName = String(copy.name || '').trim().toLowerCase();
    const sameName: PersonLike[] = [];
    for (const row of personnelRows) {
      const person = JSON.parse(row.payload) as PersonLike;
      if (String(person.name || '').trim().toLowerCase() === targetName) {
        sameName.push(person);
      }
    }
    if (sameName.length === 1) matched = sameName[0];
  }
  if (matched) {
    copy.position = copy.position || matched.position || '';
    copy.dept = copy.dept || matched.dept || '';
  }
  return copy;
}

export function visible(u: AuthUser, kind: string, r: AnyRecord): boolean {
  const role = u.role;
  if (role === 'admin') return kind === 'tasks' || kind === 'personnel';
  if (role === 'cthdcv') return true;
  if (kind === 'finance') return CASH.has(role);
  if (MANAGERS.has(role) || role === 'coordinator') return true;
  if (kind === 'tasks' && isGlobalTaskManagerPerson(u)) return true;
  if (kind === 'personnel') {
    return normalizeDept(r.dept) === normalizeDept(u.dept) || role === 'accountant' || role === 'finance';
  }
  const isDeptSupervisor = isDeptSupervisorPerson(u);
  const normUserDept = normalizeDept(u.dept);
  const sameDept = Boolean(normUserDept) && normalizeDept(r.dept) === normUserDept;
  if (kind === 'tasks' && isDeptSupervisor && sameDept) return true;

  const relatedIds = [
    r.owner,
    r.executor,
    r.reviewer,
    r.accepted_by,
    r.receiver,
    r.sender,
    r.approver,
    r.assigned_by,
  ];
  if (relatedIds.includes(u.id)) return true;
  if (kind === 'handoffs' && Array.isArray(r.participants)) {
    return r.participants.some((x: AnyRecord) => x?.receiver === u.id);
  }
  return false;
}

export async function authorize(
  c: PoolConnection,
  u: AuthUser,
  kind: string,
  rInput: AnyRecord,
  old: AnyRecord | null,
): Promise<AnyRecord> {
  const r = { ...rInput };
  const role = u.role;
  const uid = u.id;

  if (role === 'cthdcv') {
    throw badRequest('CTHĐCV chỉ có quyền xem và giám sát; không được tạo, sửa, duyệt hoặc xác nhận dữ liệu.');
  }
  if (role === 'admin') {
    if (kind === 'tasks' || kind === 'personnel') return r;
    throw badRequest('Tài khoản kỹ thuật không phê duyệt nghiệp vụ.');
  }
  if (old && !visible(u, kind, old)) {
    throw badRequest('Không có quyền với bản ghi này.');
  }

  if (kind === 'finance') {
    if (!CASH.has(role)) throw badRequest('Không có quyền xem tài chính.');
    const actualStates = new Set(['verified', 'received', 'paid']);
    if ((actualStates.has(r.status) || (old && actualStates.has(old.status))) && role !== 'accountant') {
      if (
        !old ||
        ['status', 'amount', 'type', 'entity', 'date', 'evidence'].some((k) => r[k] !== old[k])
      ) {
        throw badRequest('Chỉ Kế toán được xác nhận tiền thực tế và số dư.');
      }
    }
  } else if (kind === 'personnel') {
    if (!MANAGERS.has(role) && role !== 'coordinator') {
      throw badRequest('Chỉ đầu mối nhân sự hoặc lãnh đạo được sửa danh mục.');
    }
  } else if (kind === 'tasks') {
    const isAssigner = Boolean(old && uid === old.assigned_by);
    const isOwner = Boolean(old && uid === old.owner);
    const isExecutor = Boolean(old && uid === old.executor);
    const isReviewer = Boolean(old && uid === old.reviewer);
    const isExecReviewer = isGlobalTaskManagerPerson(u);
    const isGlobalManager = MANAGERS.has(role) || role === 'coordinator' || isExecReviewer;
    const normU = normalizeDept(u.dept);
    const sameDept = Boolean(normU && normU === normalizeDept((old || r).dept));
    const isDeptSupervisor = isDeptSupervisorPerson(u) && sameDept;

    if (!old) {
      if (!isGlobalManager && !isTaskManagerPerson(u) && uid !== r.owner && uid !== r.assigned_by) {
        throw badRequest('Chỉ người từ cấp Phó ban trở lên mới được tạo và giao công việc.');
      }
    } else if (!(isGlobalManager || isDeptSupervisor || isAssigner || isOwner || isExecutor || isReviewer || isExecReviewer)) {
      throw badRequest('Bạn không có quyền cập nhật công việc này.');
    }

    const isExecutionEditor = Boolean(isOwner || isExecutor || isDeptSupervisor);
    const isAcceptanceEditor = Boolean(isReviewer || isExecReviewer);

    if (old && !isGlobalManager) {
      const zone1Fields = ['title', 'owner', 'executor', 'reviewer', 'priority', 'due', 'expected', 'finance_link', 'period', 'dept'];
      const zone2Fields = ['status', 'result', 'evidence', 'timeline', 'related_depts'];
      const zone3Fields = ['completion', 'timing', 'quality', 'work_score', 'accepted_by', 'accepted_at', 'review_note'];
      const allowed = new Set<string>();
      if (isAssigner || isOwner) zone1Fields.forEach((f) => allowed.add(f));
      if (isExecutionEditor) zone2Fields.forEach((f) => allowed.add(f));
      if (isAcceptanceEditor) {
        zone3Fields.forEach((f) => allowed.add(f));
        allowed.add('status');
      }
      allowed.delete('task_code');
      allowed.delete('assigned_by');
      allowed.delete('id');

      const allKeys = new Set([...Object.keys(old), ...Object.keys(r)]);
      for (const k of allKeys) {
        if (!allowed.has(k)) {
          if (k in old) r[k] = old[k];
          else delete r[k];
        }
      }
    }

    if ((isExecutor || isOwner) && !isGlobalManager && r.status === 'accepted') {
      throw badRequest('Người phụ trách/người thực hiện không được tự xác nhận nghiệm thu.');
    }

    if ('timeline' in r) {
      const incoming = r.timeline ?? [];
      if (!Array.isArray(incoming) || incoming.length > 5) {
        throw badRequest('Timeline chỉ được có tối đa 5 bước.');
      }
      const previous: AnyRecord[] = Array.isArray(old?.timeline) ? old.timeline : [];
      const clean: AnyRecord[] = [];
      for (let idx = 0; idx < incoming.length; idx++) {
        const step = incoming[idx];
        if (!step || typeof step !== 'object' || Array.isArray(step)) {
          throw badRequest('Dữ liệu Timeline không hợp lệ.');
        }
        const title = String(step.title || '').trim();
        const due = String(step.due || '').trim();
        if (!title && !due && !step.completed) {
          const hasLater = incoming
            .slice(idx + 1)
            .some((x) => x && typeof x === 'object' && (String(x.title || '').trim() || String(x.due || '').trim() || x.completed));
          if (hasLater) {
            throw badRequest(`Không được bỏ trống B${idx + 1} khi đã khai báo bước phía sau.`);
          }
          continue;
        }
        if (!title || !due) {
          throw badRequest(`Bước B${idx + 1} cần có tên bước và ngày hoàn thành dự kiến.`);
        }
        parseValidIsoDate(due);
        const was = idx < previous.length ? previous[idx] : {};
        const requestedDone = Boolean(step.completed);
        if (was.completed && !requestedDone) {
          throw badRequest(`Bước B${idx + 1} đã hoàn thành, không được bỏ xác nhận.`);
        }
        if (was.completed && (title !== was.title || due !== was.due)) {
          throw badRequest(`Bước B${idx + 1} đã hoàn thành, không được sửa nội dung hoặc ngày.`);
        }
        const item: AnyRecord = { title, due, completed: Boolean(was.completed) };
        if (requestedDone && !was.completed) {
          if (!isExecutor && !isOwner) {
            throw badRequest('Chỉ người phụ trách hoặc người thực hiện được xác nhận hoàn thành bước Timeline.');
          }
          item.completed = true;
          item.completed_by = uid;
          item.completed_at = nowIso();
        } else if (was.completed) {
          item.completed_by = was.completed_by || '';
          item.completed_at = was.completed_at || '';
        }
        clean.push(item);
      }
      r.timeline = clean;
    }

    if (r.status === 'submitted' && (!old || old.status !== 'submitted')) {
      if (!String(r.result || '').trim()) {
        throw badRequest('Cần cập nhật kết quả thực tế trước khi gửi nghiệm thu.');
      }
    }

    if (r.status === 'accepted' && (!old || old.status !== 'accepted')) {
      if (!isReviewer && !isExecReviewer) {
        throw badRequest('Chỉ Người nghiệm thu được giao, Chủ tịch, CEO hoặc PTGĐ mới được xác nhận nghiệm thu.');
      }
      if (!String(r.result || '').trim()) {
        throw badRequest('Nghiệm thu cần có kết quả thực tế.');
      }
      if (r.timing === undefined || r.timing === null || r.timing === '' || r.quality === undefined || r.quality === null || r.quality === '') {
        throw badRequest('Nghiệm thu cần điểm tiến độ và chất lượng (0–100).');
      }
      const timingNum = Number(r.timing);
      const qualityNum = Number(r.quality);
      if (!Number.isFinite(timingNum) || !Number.isFinite(qualityNum) || timingNum < 0 || timingNum > 100 || qualityNum < 0 || qualityNum > 100) {
        throw badRequest('Điểm tiến độ và chất lượng phải nằm trong khoảng 0–100.');
      }
      r.accepted_by = uid;
      r.accepted_at = nowIso();
      r.work_score = Number(((timingNum + qualityNum) / 2).toFixed(1));
    } else if (old && old.status === 'accepted' && r.status !== 'accepted') {
      if (!isReviewer && !isExecReviewer && !isGlobalManager) {
        throw badRequest('Chỉ người nghiệm thu hoặc lãnh đạo cấp công ty mới được mở lại kết quả đã nghiệm thu.');
      }
      r.accepted_by = '';
      r.accepted_at = '';
      r.work_score = '';
    } else if (r.status === 'accepted' && old && old.status === 'accepted') {
      if (r.timing !== undefined && r.timing !== null && r.timing !== '' && r.quality !== undefined && r.quality !== null && r.quality !== '') {
        r.work_score = Number(((Number(r.timing) + Number(r.quality)) / 2).toFixed(1));
      }
    }
  } else if (kind === 'handoffs') {
    const participants: AnyRecord[] = Array.isArray(r.participants) ? r.participants.map((p) => ({ ...p })) : [];
    const previous: AnyRecord[] = Array.isArray(old?.participants)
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
    const isSender = old ? uid === old.sender : uid === r.sender;
    const mine = previous.filter((x) => x.receiver === uid);

    if (!old) {
      if (!MANAGERS.has(role) && role !== 'head' && role !== 'coordinator' && r.sender !== uid) {
        throw badRequest('Người gửi phải là tài khoản hiện tại.');
      }
      if (!r.sender) r.sender = uid;
      if (r.sender !== uid && !MANAGERS.has(role) && role !== 'head' && role !== 'coordinator') {
        throw badRequest('Không được giả mạo người gửi.');
      }
      if (r.status === 'closed') {
        throw badRequest('Không thể đóng yêu cầu ngay khi vừa tạo.');
      }
    } else if (isSender) {
      if (old.status === 'closed') {
        throw badRequest('Yêu cầu đã đóng và được lưu trong Lịch sử đã đóng; không thể chỉnh sửa.');
      }
      if (r.sender !== old.sender) {
        throw badRequest('Không được thay đổi người gửi.');
      }
      const incomingReceivers = new Set(participants.map((x) => x.receiver).filter(Boolean));
      for (const oldPart of previous) {
        const receiver = oldPart.receiver;
        const progressed =
          !['sent', ''].includes(String(oldPart.status || '')) || Boolean(oldPart.response || oldPart.evidence);
        if (progressed && !incomingReceivers.has(receiver)) {
          throw badRequest('Không thể xóa hoặc đổi ban đã tiếp nhận/đang xử lý/đã phản hồi.');
        }
      }
      if (r.status === 'closed') {
        if (uid !== old.sender) {
          throw badRequest('Chỉ người đề nghị phối hợp (người gửi) mới được đóng yêu cầu.');
        }
        r.closed_by = uid;
        r.closed_at = nowIso();
      } else {
        for (const part of participants) {
          const oldPart = previous.find((x) => x.receiver && x.receiver === part.receiver);
          if (oldPart) {
            for (const key of ['status', 'response', 'evidence', 'received_at', 'responded_at', 'responded_by']) {
              part[key] = oldPart[key] ?? '';
            }
          }
        }
      }
      r.participants = participants;
    } else if (mine.length > 0) {
      if (r.status === 'closed' || old?.status === 'closed') {
        throw badRequest('Yêu cầu đã đóng, không thể cập nhật.');
      }
      for (const key of ['title', 'sender', 'task_id', 'due', 'request', 'dept', 'receiver', 'response', 'evidence']) {
        if (r[key] !== old[key]) {
          throw badRequest('Người nhận không được sửa nội dung yêu cầu chung.');
        }
      }
      if (participants.length !== previous.length) {
        throw badRequest('Không được thay đổi danh sách ban phối hợp.');
      }
      for (let idx = 0; idx < previous.length; idx++) {
        const oldPart = previous[idx];
        const newPart = participants[idx];
        if (newPart.receiver !== oldPart.receiver || newPart.dept !== oldPart.dept) {
          throw badRequest('Không được thay đổi ban hoặc người nhận.');
        }
        if (oldPart.receiver === uid) {
          if (!['received', 'missing', 'doing', 'submitted'].includes(newPart.status)) {
            throw badRequest('Trạng thái phản hồi không hợp lệ.');
          }
          if (['missing', 'doing', 'submitted'].includes(newPart.status) && !String(newPart.response || '').trim()) {
            throw badRequest('Cần nhập phản hồi hoặc kết quả trước khi cập nhật trạng thái.');
          }
          if (oldPart.status === 'submitted' && newPart.status !== 'submitted') {
            throw badRequest('Kết quả đã gửi, đề nghị người gửi yêu cầu làm lại nếu cần.');
          }
          if (['received', 'doing', 'submitted'].includes(newPart.status) && !oldPart.received_at) {
            newPart.received_at = nowIso();
          }
          if (
            newPart.status !== oldPart.status ||
            newPart.response !== oldPart.response ||
            newPart.evidence !== oldPart.evidence
          ) {
            newPart.responded_at = nowIso();
            newPart.responded_by = uid;
          }
        } else {
          for (const key of ['status', 'response', 'evidence', 'received_at', 'responded_at', 'responded_by']) {
            newPart[key] = oldPart[key] ?? '';
          }
        }
      }
      if (participants.length > 0 && participants.every((x) => x.status === 'submitted')) {
        r.status = 'waiting_close';
      } else if (participants.some((x) => ['received', 'missing', 'doing', 'submitted'].includes(x.status))) {
        r.status = 'doing';
      } else {
        r.status = 'sent';
      }
      r.participants = participants;
    } else {
      throw badRequest('Chỉ người gửi hoặc người nhận được phân công mới được cập nhật yêu cầu này.');
    }
  } else if (kind === 'decisions') {
    if (old && ['approved', 'rejected', 'closed'].includes(old.status) && !MANAGERS.has(role)) {
      throw badRequest('Không tự sửa quyết định đã được chốt; trình lãnh đạo thay đổi.');
    }
    if (r.status === 'approved' || r.status === 'rejected') {
      if ((!MANAGERS.has(role) && role !== 'head') || (uid !== r.approver && role !== 'chair')) {
        throw badRequest('Chỉ lãnh đạo có thẩm quyền được duyệt.');
      }
      r.decided_by = uid;
      r.decided_at = nowIso();
    }
    if (old && !MANAGERS.has(role) && role !== 'coordinator') {
      for (const key of ['title', 'approver', 'owner', 'due', 'proposal', 'dept']) {
        if (r[key] !== old[key]) {
          throw badRequest('Không tự đổi đề nghị đã trình.');
        }
      }
    }
    if (r.status === 'closed') {
      if (!MANAGERS.has(role) || !r.evidence) {
        throw badRequest('Lãnh đạo xác nhận đóng quyết định sau khi có bằng chứng thực hiện.');
      }
    }
  }

  return r;
}

export async function validateRecord(c: PoolConnection, kind: string, r: AnyRecord): Promise<void> {
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    throw badRequest('Dữ liệu không hợp lệ.');
  }
  if (kind !== 'tasks' && kind !== 'handoffs' && !String(r.title || r.name || '').trim()) {
    throw badRequest('Cần nhập tên hoặc nội dung.');
  }
  if (kind === 'tasks' && !String(r.title || '').trim()) {
    r.title = 'Bản nháp chưa đặt tên';
  }
  if (JSON.stringify(r).length > 60000) {
    throw badRequest('Bản ghi quá dài.');
  }
  if (kind in STATES && !STATES[kind].has(r.status)) {
    throw badRequest('Trạng thái không hợp lệ.');
  }

  for (const key of ['owner', 'executor', 'reviewer', 'receiver', 'sender', 'approver']) {
    if (!r[key]) continue;
    let ok = false;
    const [uRows] = await c.execute<RowDataPacket[]>(
      'SELECT 1 FROM users WHERE id = ? AND active = 1',
      [String(r[key])],
    );
    if (uRows.length > 0) {
      ok = true;
    } else if (kind === 'tasks' && (key === 'owner' || key === 'executor')) {
      const [pRows] = await c.execute<RowDataPacket[]>(
        "SELECT 1 FROM records WHERE kind = 'personnel' AND id = ?",
        [String(r[key])],
      );
      if (pRows.length > 0) ok = true;
    }
    if (!ok) {
      throw badRequest('Người phụ trách phải là tài khoản hoạt động hoặc thuộc danh sách nhân sự được phép.');
    }
  }

  if (kind === 'handoffs') {
    const participants: AnyRecord[] = Array.isArray(r.participants) ? r.participants : [];
    if (participants.length > 3) {
      throw badRequest('Yêu cầu phối hợp tối đa 03 ban phối hợp.');
    }
    const isDraft = r.status === 'draft';
    if (
      !isDraft &&
      (!String(r.request || '').trim() ||
        !r.due ||
        !participants.some((x) => x && typeof x === 'object' && x.dept && x.receiver))
    ) {
      throw badRequest('Yêu cầu đã gửi cần giữ nội dung, hạn phản hồi và ít nhất một ban có người nhận đầy đủ.');
    }
    const seenDepts = new Set<string>();
    const seenUsers = new Set<string>();
    for (const part of participants) {
      if (!part || typeof part !== 'object') {
        throw badRequest('Thông tin ban phối hợp không hợp lệ.');
      }
      const dept = String(part.dept || '').trim();
      const receiver = String(part.receiver || '').trim();
      if (dept && seenDepts.has(dept)) {
        throw badRequest('Mỗi ban chỉ được chọn một lần trong cùng yêu cầu.');
      }
      if (receiver && seenUsers.has(receiver)) {
        throw badRequest('Không chọn trùng người nhận.');
      }
      if (dept) seenDepts.add(dept);
      if (receiver) {
        seenUsers.add(receiver);
        const [pRows] = await c.execute<RowDataPacket[]>(
          'SELECT dept FROM users WHERE id = ? AND active = 1',
          [receiver],
        );
        if (pRows.length === 0) {
          throw badRequest('Người nhận phải là tài khoản đang hoạt động.');
        }
        if (dept && pRows[0].dept !== dept) {
          throw badRequest('Người nhận phải thuộc đúng ban phối hợp đã chọn.');
        }
      }
      const pStatus = part.status || 'sent';
      if (!['sent', 'received', 'missing', 'doing', 'submitted', 'redo'].includes(pStatus)) {
        throw badRequest('Trạng thái ban phối hợp không hợp lệ.');
      }
    }
  }

  if (kind === 'tasks' || kind === 'decisions' || kind === 'handoffs') {
    if (r.due) parseValidIsoDateTime(String(r.due));
    if (r.execution_due) parseValidIsoDateTime(String(r.execution_due));
  }

  if (kind === 'tasks') {
    const timeline = r.timeline ?? [];
    if (!Array.isArray(timeline) || timeline.length > 5) {
      throw badRequest('Timeline chỉ được có tối đa 5 bước.');
    }
    for (let idx = 0; idx < timeline.length; idx++) {
      const step = timeline[idx];
      if (!step || typeof step !== 'object') throw badRequest('Dữ liệu Timeline không hợp lệ.');
      if (!String(step.title || '').trim() && !step.due && !step.completed) {
        throw badRequest(`Không được bỏ trống B${idx + 1} khi đã khai báo bước phía sau.`);
      }
      if (!String(step.title || '').trim() || !step.due) {
        throw badRequest(`Bước B${idx + 1} cần có tên bước và ngày hoàn thành dự kiến.`);
      }
      parseValidIsoDate(String(step.due));
    }

    const relatedDepts = r.related_depts ?? [];
    if (
      !Array.isArray(relatedDepts) ||
      relatedDepts.some((x) => typeof x !== 'string' || !x.trim())
    ) {
      throw badRequest('Danh sách ban liên quan không hợp lệ.');
    }
    r.related_depts = Array.from(new Set(relatedDepts.map((x: string) => x.trim())));

    const ownerPerson = await personForId(c, r.owner);
    if (r.owner && !isTaskManagerPerson(ownerPerson)) {
      throw badRequest('Người phụ trách phải từ cấp Phó ban trở lên.');
    }
    if (ownerPerson) {
      r.dept = ownerPerson.dept || r.dept || '';
    }

    const reviewer = String(r.reviewer || '').trim();
    if (reviewer) {
      const [rvRows] = await c.execute<RowDataPacket[]>('SELECT id, active FROM users WHERE id = ?', [reviewer]);
      const reviewerPerson = await personForId(c, reviewer);
      if (rvRows.length === 0 || !rvRows[0].active || !isTaskManagerPerson(reviewerPerson)) {
        throw badRequest('Người nghiệm thu phải có tài khoản đang hoạt động và giữ chức vụ từ cấp Phó ban trở lên.');
      }
      r.reviewer = reviewer;
    } else {
      r.reviewer = '';
    }

    const titleWords = String(r.title || '').trim().split(/\s+/).filter(Boolean);
    if (titleWords.length > 10) {
      throw badRequest('Tên việc / nội dung không được vượt quá 10 từ.');
    }

    if (r.confirmer) {
      const [uC] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ? AND active = 1', [String(r.confirmer)]);
      const [pC] = await c.execute<RowDataPacket[]>("SELECT 1 FROM records WHERE kind = 'personnel' AND id = ?", [String(r.confirmer)]);
      if (uC.length === 0 && pC.length === 0) {
        throw badRequest('Người xác nhận phải thuộc danh sách nhân sự được phép hoặc có tài khoản hoạt động.');
      }
    }

    if (r.priority && !['P1', 'P2', 'P3', 'P4'].includes(r.priority)) {
      throw badRequest('Mức ưu tiên phải từ P1 đến P4.');
    }
    if (r.period && !['week', 'half1', 'half2', 'month', 'quarter'].includes(r.period)) {
      throw badRequest('Kỳ đánh giá không hợp lệ.');
    }

    if (
      r.status === 'accepted' &&
      (!String(r.result || '').trim() ||
        r.timing === undefined ||
        r.timing === null ||
        r.timing === '' ||
        r.quality === undefined ||
        r.quality === null ||
        r.quality === '')
    ) {
      throw badRequest('Nghiệm thu cần kết quả và đủ hai điểm đánh giá.');
    }

    for (const key of ['completion', 'quality', 'timing']) {
      if (r[key] !== undefined && r[key] !== null && r[key] !== '') {
        const val = Number(r[key]);
        if (!Number.isFinite(val) || val < 0 || val > 100) {
          throw badRequest('Tỷ lệ hoàn thành và điểm đánh giá phải từ 0 đến 100.');
        }
      }
    }
  }

  if (kind === 'handoffs' && !r.sender) {
    throw badRequest('Cần xác định người gửi yêu cầu phối hợp.');
  }
  if (kind === 'handoffs' && r.status !== 'draft' && !r.due) {
    throw badRequest('Khi gửi yêu cầu cần có hạn phản hồi.');
  }
  if (kind === 'decisions' && (!r.approver || !r.due)) {
    throw badRequest('Đề nghị phải có người quyết định và hạn.');
  }

  if (kind === 'finance') {
    if (!['opening', 'in', 'out'].includes(r.type)) {
      throw badRequest('Loại tiền không hợp lệ.');
    }
    if (!r.entity || !r.date) {
      throw badRequest('Cần pháp nhân và ngày.');
    }
    const amount = r.amount;
    if (
      typeof amount === 'boolean' ||
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 9e14 ||
      !Number.isInteger(amount)
    ) {
      throw badRequest('Nhập số tiền VND nguyên hợp lệ.');
    }
    if (r.type !== 'opening' && amount === 0) {
      throw badRequest('Khoản thu chi phải lớn hơn 0.');
    }
    if (r.type === 'opening' && r.status !== 'verified') {
      throw badRequest('Số dư đầu kỳ phải do Kế toán xác nhận.');
    }
    if (r.type === 'in' && !['pending', 'uncertain', 'received'].includes(r.status)) {
      throw badRequest('Trạng thái khoản thu không phù hợp.');
    }
    if (r.type === 'out' && !['pending', 'paid'].includes(r.status)) {
      throw badRequest('Trạng thái khoản chi không phù hợp.');
    }
    if (['verified', 'received', 'paid'].includes(r.status) && !r.evidence) {
      throw badRequest('Tiền thực tế cần căn cứ xác nhận.');
    }
    parseValidIsoDate(String(r.date));
    if (['verified', 'received', 'paid'].includes(r.status) && String(r.date) > todayVn()) {
      throw badRequest('Không xác nhận tiền thực tế của ngày tương lai.');
    }

    if (r.type !== 'opening') {
      const [finRows] = await c.execute<RowDataPacket[]>("SELECT payload FROM records WHERE kind = 'finance'");
      for (const frow of finRows) {
        const v = JSON.parse(frow.payload) as AnyRecord;
        if (v.type === 'opening' && v.entity === r.entity && String(r.date) < String(v.date)) {
          throw badRequest('Giao dịch trước ngày số dư gốc; cần đối chiếu lại dữ liệu đầu kỳ.');
        }
      }
    } else {
      const [existing] = await c.execute<RowDataPacket[]>(
        "SELECT payload FROM records WHERE kind = 'finance' AND id <> ?",
        [String(r.id || '')],
      );
      const dup = existing.some((x) => {
        const v = JSON.parse(x.payload) as AnyRecord;
        return v.type === 'opening' && v.entity === r.entity;
      });
      if (dup) {
        throw badRequest('Mỗi pháp nhân chỉ có một số dư gốc; điều chỉnh phải giữ lịch sử.');
      }
    }
  }
}

export async function saveRecordTx(
  c: PoolConnection,
  u: AuthUser,
  kind: string,
  rInput: AnyRecord,
  revision: unknown,
  newIdGenerator: () => string,
): Promise<string> {
  if (!KINDS.has(kind)) throw badRequest('Loại hồ sơ không hợp lệ.');
  if (!rInput || typeof rInput !== 'object' || Array.isArray(rInput)) {
    throw badRequest('Dữ liệu không hợp lệ.');
  }

  let r = { ...rInput };
  const originalId =
    kind === 'personnel' ? String(r.original_id || r.id || '').trim() : String(r.id || '');
  const rid = String(r.id || newIdGenerator()).trim();
  const lookupId = kind === 'personnel' && originalId ? originalId : rid;

  const [rows] = await c.execute<RowDataPacket[]>(
    'SELECT id, kind, payload, rev, updated FROM records WHERE id = ? FOR UPDATE',
    [lookupId],
  );
  const row = rows[0] ?? null;
  const old: AnyRecord | null = row ? JSON.parse(row.payload) : null;

  if (kind === 'personnel' && row && row.kind !== 'personnel') {
    throw badRequest('Mã nhân sự gốc không hợp lệ.');
  }
  if (kind === 'personnel' && rid !== originalId) {
    const [colRows] = await c.execute<RowDataPacket[]>('SELECT kind FROM records WHERE id = ?', [rid]);
    if (colRows.length > 0) {
      throw badRequest('Mã nhân sự mới đã tồn tại. Hãy chọn mã khác.');
    }
    const [uCol] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [rid]);
    const [uOrig] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [originalId]);
    if (uCol.length > 0 && uOrig.length === 0) {
      throw badRequest('Mã này đã được dùng làm tên đăng nhập.');
    }
  }

  if (row && row.kind !== kind) {
    throw badRequest('Mã bản ghi trùng loại khác.');
  }
  if (row && revision !== row.rev) {
    throw conflict('Người khác đã cập nhật. Tải lại và kiểm tra trước khi sửa.');
  }

  r.id = rid;
  if (kind === 'personnel' && u.role === 'admin') {
    r.confirmed = 'Đã xác nhận';
    r.confirmed_by = u.id;
    r.confirmed_at = nowIso();
  }

  if (kind === 'tasks') {
    if (old) {
      r.task_code = old.task_code || (await nextTaskCode(c, r.dept || old.dept, true));
      if (!old.assigned_by) {
        const [aRows] = await c.execute<RowDataPacket[]>(
          "SELECT actor FROM audit WHERE kind = 'tasks' AND rid = ? AND action IN ('create', 'import_create') ORDER BY seq LIMIT 1",
          [rid],
        );
        old.assigned_by = aRows[0]?.actor || '';
      }
      r.assigned_by = old.assigned_by || '';
      if (!old.executor) {
        r.executor = old.owner || r.executor || '';
        const prior = old.assigned_by || '';
        const [elig] = await c.execute<RowDataPacket[]>(
          "SELECT 1 FROM users WHERE id = ? AND active = 1 AND role <> 'admin'",
          [prior],
        );
        r.owner = elig.length > 0 ? prior : old.owner || r.owner || '';
      }
    } else {
      r.task_code = await nextTaskCode(c, r.dept, true);
      r.assigned_by = u.id;
    }
  }

  if (kind === 'tasks' && isDeptSupervisorPerson(u) && !MANAGERS.has(u.role) && u.role !== 'coordinator') {
    for (const fieldName of ['owner', 'executor']) {
      if (old && r[fieldName] === old[fieldName]) continue;
      if (!String(r[fieldName] || '').trim()) continue;
      const person = await personForId(c, r[fieldName]);
      if (!person || normalizeDept(person.dept) !== normalizeDept(u.dept)) {
        throw badRequest(
          'Trưởng ban/Phó ban chỉ được phân công nhân sự thuộc ban mình; phối hợp liên ban thực hiện qua chức năng Phối hợp liên ban.',
        );
      }
    }
  }

  r = await authorize(c, u, kind, r, old);
  await validateRecord(c, kind, r);
  delete r._rev;
  delete r._updated;
  delete r.original_id;

  const ts = nowIso();
  if (row && kind === 'personnel' && rid !== originalId) {
    const [allRefs] = await c.execute<RowDataPacket[]>('SELECT id, kind, payload FROM records');
    for (const refRow of allRefs) {
      const payload = JSON.parse(refRow.payload) as AnyRecord;
      let changed = false;
      for (const key of ['owner', 'confirmer', 'assigned_by', 'sender', 'receiver', 'approver']) {
        if (payload[key] === originalId) {
          payload[key] = rid;
          changed = true;
        }
      }
      if (changed) {
        await c.execute('UPDATE records SET payload = ?, rev = rev + 1, updated = ? WHERE id = ?', [
          JSON.stringify(payload),
          ts,
          refRow.id,
        ]);
      }
    }
    const [origUsers] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [originalId]);
    if (origUsers.length > 0) {
      await c.execute('UPDATE users SET id = ? WHERE id = ?', [rid, originalId]);
      await c.execute('UPDATE sessions SET uid = ? WHERE uid = ?', [rid, originalId]);
    }
    await c.execute('UPDATE records SET id = ?, payload = ?, rev = rev + 1, updated = ? WHERE id = ?', [
      rid,
      JSON.stringify(r),
      ts,
      originalId,
    ]);
  } else if (row) {
    await c.execute('UPDATE records SET payload = ?, rev = rev + 1, updated = ? WHERE id = ?', [
      JSON.stringify(r),
      ts,
      rid,
    ]);
  } else {
    await c.execute('INSERT INTO records (id, kind, payload, rev, updated) VALUES (?, ?, ?, 1, ?)', [
      rid,
      kind,
      JSON.stringify(r),
      ts,
    ]);
  }

  await writeAudit(c, u.id, old ? 'update' : 'create', kind, rid, old, r);
  return rid;
}

export async function buildAppState(c: PoolConnection, u: AuthUser): Promise<Record<string, unknown>> {
  const state: Record<string, AnyRecord[]> = {
    tasks: [],
    handoffs: [],
    decisions: [],
    finance: [],
    personnel: [],
  };

  const [recRows] = await c.execute<RowDataPacket[]>('SELECT id, kind, payload, rev, updated FROM records');
  const personnelMap = new Map<string, string>();
  for (const row of recRows) {
    if (row.kind === 'personnel') {
      try {
        const p = JSON.parse(row.payload) as AnyRecord;
        personnelMap.set(String(row.id), String(p.name || ''));
      } catch {
        // ignore
      }
    }
  }

  const [taskAudits] = await c.execute<RowDataPacket[]>(
    "SELECT rid, actor FROM audit WHERE kind = 'tasks' AND action IN ('create', 'import_create') ORDER BY seq ASC",
  );
  const firstActorMap = new Map<string, string>();
  for (const a of taskAudits) {
    if (!firstActorMap.has(String(a.rid))) firstActorMap.set(String(a.rid), String(a.actor));
  }

  for (const row of recRows) {
    const rec = JSON.parse(row.payload) as AnyRecord;
    rec._rev = row.rev;
    rec._updated = row.updated;
    if (row.kind === 'tasks') {
      if (!rec.assigned_by) {
        rec.assigned_by = firstActorMap.get(String(row.id)) || '';
      }
      if (rec.assigned_by) {
        const pName = personnelMap.get(String(rec.assigned_by));
        rec.assigned_by_name = pName || 'Chưa đối chiếu hồ sơ nhân sự';
      }
    }
    if (visible(u, row.kind, rec)) {
      if (state[row.kind]) state[row.kind].push(rec);
    }
  }

  const [uRows] = await c.execute<RowDataPacket[]>(
    'SELECT id, name, role, dept, position, active FROM users',
  );
  const enrichedUsers: PersonLike[] = [];
  for (const row of uRows) {
    enrichedUsers.push(await enrichUserFromPersonnel(c, row as PersonLike));
  }
  state.users = enrichedUsers as AnyRecord[];

  const taskPeople: AnyRecord[] = [];
  const [pOrdered] = await c.execute<RowDataPacket[]>(
    "SELECT id, payload FROM records WHERE kind = 'personnel' ORDER BY id",
  );
  for (const prow of pOrdered) {
    const person = JSON.parse(prow.payload) as PersonLike;
    if (isTaskManagerPerson(person)) {
      taskPeople.push({
        id: person.id || prow.id,
        name: person.name,
        dept: person.dept,
        position: person.position,
      });
    }
  }
  for (const urow of uRows) {
    if (!urow.active) continue;
    const person = urow as PersonLike;
    if (isTaskManagerPerson(person) && !taskPeople.some((x) => x.id === urow.id)) {
      taskPeople.push({
        id: urow.id,
        name: urow.name,
        dept: urow.dept,
        position: urow.position,
      });
    }
  }
  state.task_people = taskPeople;

  state.admin_tasks = [];
  if (u.role === 'admin') {
    const [adRows] = await c.execute<RowDataPacket[]>(
      "SELECT id, payload, rev, updated FROM records WHERE kind = 'tasks' ORDER BY updated DESC",
    );
    state.admin_tasks = adRows.map((row) => ({
      ...(JSON.parse(row.payload) as AnyRecord),
      id: row.id,
      rev: row.rev,
      _rev: row.rev,
    }));
  }

  state.audit = [];
  if (MANAGERS.has(u.role) || ['admin', 'coordinator', 'cthdcv'].includes(u.role)) {
    const [aRows] = await c.execute<RowDataPacket[]>(
      'SELECT seq, at, actor, action, kind, rid FROM audit ORDER BY seq DESC LIMIT 300',
    );
    for (const row of aRows) {
      if (row.kind !== 'finance' || CASH.has(u.role)) {
        state.audit.push({ ...row });
      }
    }
  }

  return state;
}
