import type { AppUser } from '../types/ttb';

export const ROLE_NAMES: Record<string, string> = {
  admin: 'Quản trị hệ thống',
  cthdcv: 'Chủ tịch Hội đồng Cố vấn',
  chair: 'Chủ tịch',
  ceo: 'CEO',
  deputy: 'Phó Tổng giám đốc',
  head: 'Trưởng ban',
  staff: 'Nhân viên',
  accountant: 'Kế toán xác nhận',
  accountant_view: 'Kế toán (xem)',
  finance: 'Tài chính Đầu tư',
  coordinator: 'Đầu mối tổng hợp',
};

export const STATUS_LABELS: Record<string, string> = {
  pending: 'Chưa làm',
  doing: 'Đang thực hiện',
  blocked: 'Tạm dừng theo chỉ đạo',
  submitted: 'Chờ nghiệm thu / Đã gửi',
  accepted: 'Đã nghiệm thu (Đạt)',
  draft: 'Bản nháp',
  sent: 'Đã gửi',
  waiting_close: 'Chờ người gửi xác nhận',
  received: 'Đã nhận / thực thu',
  missing: 'Thiếu hồ sơ',
  closed: 'Đã đóng',
  approved: 'Đã duyệt',
  rejected: 'Không duyệt',
  uncertain: 'Chưa chắc chắn',
  verified: 'Đã xác nhận số dư',
  paid: 'Đã chi',
};

export const HANDOFF_PARTICIPANT_LABELS: Record<string, string> = {
  sent: 'Chờ tiếp nhận',
  received: 'Đã tiếp nhận',
  missing: 'Yêu cầu bổ sung',
  doing: 'Đang thực hiện',
  submitted: 'Đã gửi kết quả',
};

export const PERIOD_LABELS: Record<string, string> = {
  week: 'Tuần',
  half1: 'Nửa đầu tháng',
  half2: 'Nửa cuối tháng',
  month: 'Tháng',
  quarter: 'Quý',
};

export const PRIORITY_OPTIONS = [
  { value: 'P1', label: 'P1 · phải xử lý trước' },
  { value: 'P2', label: 'P2 · quan trọng' },
  { value: 'P3', label: 'P3 · thường xuyên' },
  { value: 'P4', label: 'P4 · có thể chờ' },
];

export const PERIOD_OPTIONS = [
  { value: 'week', label: 'Tuần' },
  { value: 'half1', label: 'Nửa đầu tháng' },
  { value: 'half2', label: 'Nửa cuối tháng' },
  { value: 'month', label: 'Tháng' },
  { value: 'quarter', label: 'Quý' },
];

export function formatMoney(n: number | string | undefined | null): string {
  const num = Number(n ?? 0);
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number.isFinite(num) ? num : 0)} ₫`;
}

export function todayVn(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

export function formatDateTime(s?: string | null): string {
  if (!s) return '—';
  return s.replace('T', ' ').slice(0, 16);
}

export function isDoneStatus(status?: string): boolean {
  return ['accepted', 'closed', 'rejected', 'received', 'paid', 'verified'].includes(String(status || ''));
}

export function isLateRecord(r: { status?: string; due?: string; execution_due?: string }): boolean {
  const d = r.status === 'approved' ? r.execution_due : r.due;
  if (!d || isDoneStatus(r.status)) return false;
  const iso = d.includes('+') || d.endsWith('Z') ? d : `${d}+07:00`;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) && ts < Date.now();
}

export function statusTagColor(status?: string): 'red' | 'green' | 'gold' | 'default' {
  if (['blocked', 'missing', 'rejected'].includes(String(status))) return 'red';
  if (['accepted', 'closed', 'paid', 'verified', 'received', 'approved'].includes(String(status))) return 'green';
  return 'gold';
}

export function canViewCash(role?: string): boolean {
  return ['cthdcv', 'chair', 'ceo', 'accountant', 'accountant_view', 'finance'].includes(String(role || ''));
}

export function isReadOnlyRole(role?: string): boolean {
  return role === 'cthdcv';
}

export function userDisplayName(users: AppUser[], id?: string | null): string {
  if (!id) return 'Chưa giao người';
  return users.find((u) => u.id === id)?.name || id;
}

export function deptKey(x?: string | null): string {
  return String(x || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export const SENIOR_POS_REGEX =
  /phó ban|trưởng ban|phó tổng giám đốc|tổng giám đốc|\bceo\b|chủ tịch|chánh vp|chánh văn phòng|ktt|kế toán trưởng/i;

export const EXEC_POS_REGEX = /phó tổng giám đốc|tổng giám đốc|\bceo\b|chủ tịch/i;

export const DEPT_SUPERVISOR_POS_REGEX = /phó ban|trưởng ban|ktt|kế toán trưởng|chánh vp|chánh văn phòng/i;
