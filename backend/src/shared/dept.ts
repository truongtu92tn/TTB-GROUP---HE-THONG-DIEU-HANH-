export const ROLES = new Set([
  'admin',
  'cthdcv',
  'chair',
  'ceo',
  'deputy',
  'head',
  'staff',
  'accountant',
  'accountant_view',
  'finance',
  'coordinator',
]);

export const KINDS = new Set(['tasks', 'handoffs', 'decisions', 'finance', 'personnel']);
export const MANAGERS = new Set(['chair', 'ceo', 'deputy']);
export const CASH = new Set(['chair', 'ceo', 'accountant', 'accountant_view', 'finance', 'cthdcv']);

export const STATES: Record<string, Set<string>> = {
  tasks: new Set(['pending', 'doing', 'blocked', 'submitted', 'accepted']),
  handoffs: new Set(['draft', 'sent', 'doing', 'waiting_close', 'closed']),
  decisions: new Set(['pending', 'approved', 'rejected', 'closed']),
  finance: new Set(['pending', 'uncertain', 'verified', 'received', 'paid']),
};

export const DEPT_PREFIXES: Record<string, string> = {
  'Lãnh đạo': 'LD',
  'Ban Tài chính Đầu tư': 'TCDT',
  'Ban Kế toán': 'KT',
  'Ban Kinh doanh': 'KD',
  'Kinh doanh': 'KD',
  'Ban QLDA': 'QLDA',
  'Điều hành dự án Bắc Ninh': 'QLDA',
  'Điều hành dự án Bình Minh Phát': 'QLDA',
  'Pháp lý': 'PC',
  'Hành chính': 'HCNS',
  'Hành chính Nhân sự': 'HCNS',
  'Đơn vị tư vấn': 'DVTV',
};

export function taskPrefix(dept: unknown): string {
  const d = String(dept ?? '').trim();
  if (d in DEPT_PREFIXES) return DEPT_PREFIXES[d];
  if (d.includes('Tài chính')) return 'TCDT';
  if (d.includes('Kế toán')) return 'KT';
  if (d.includes('Kinh doanh')) return 'KD';
  if (d.includes('QLDA') || d.includes('dự án')) return 'QLDA';
  if (d.includes('Pháp lý') || d.includes('Pháp chế')) return 'PC';
  if (d.includes('Hành chính') || d.includes('Văn phòng')) return 'HCNS';
  if (d.toLowerCase().includes('tư vấn')) return 'DVTV';
  return 'LD';
}

const DEPT_ALIASES: Record<string, string> = {
  tcdt: 'bantaichinhdautu',
  bantaichinhdautu: 'bantaichinhdautu',
  kt: 'banketoan',
  banketoan: 'banketoan',
  kd: 'bankinhdoanh',
  bankinhdoanh: 'bankinhdoanh',
  qlda: 'banqlda',
  banqlda: 'banqlda',
  hcns: 'hanhchinhnhansu',
  hanhchinhnhansu: 'hanhchinhnhansu',
  pc: 'phaply',
  phaply: 'phaply',
  dvtv: 'donvituvan',
  donvituvan: 'donvituvan',
};

export function normalizeDept(value: unknown): string {
  const folded = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
  return DEPT_ALIASES[folded] ?? folded;
}

export interface PersonLike {
  id?: string;
  name?: string;
  role?: string;
  dept?: string;
  position?: string;
}

export function normalizedPosition(person?: PersonLike | null): string {
  return String(person?.position ?? '')
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isGlobalTaskManagerPerson(person?: PersonLike | null): boolean {
  if (!person) return false;
  const pos = normalizedPosition(person);
  const role = String(person.role ?? '');
  return (
    role === 'chair' ||
    role === 'ceo' ||
    role === 'deputy' ||
    ['pho tong giam doc', 'tong giam doc', 'ceo', 'chu tich'].some((x) => pos.includes(x))
  );
}

export function isDeptSupervisorPerson(person?: PersonLike | null): boolean {
  if (!person) return false;
  const pos = normalizedPosition(person);
  const role = String(person.role ?? '');
  return (
    role === 'head' ||
    ['pho ban', 'truong ban', 'ktt', 'ke toan truong', 'chanh vp', 'chanh van phong'].some((x) =>
      pos.includes(x),
    )
  );
}

export function isTaskManagerPerson(person?: PersonLike | null): boolean {
  if (!person) return false;
  const pos = normalizedPosition(person);
  const role = String(person.role ?? '');
  return (
    ['chair', 'ceo', 'deputy', 'head'].includes(role) ||
    [
      'pho ban',
      'truong ban',
      'pho tong giam doc',
      'tong giam doc',
      'ceo',
      'chu tich',
      'chanh vp',
      'chanh van phong',
      'ktt',
      'ke toan truong',
    ].some((x) => pos.includes(x))
  );
}

export function roleForPerson(person: PersonLike): string {
  const dept = String(person.dept ?? '').trim().toLowerCase();
  const position = String(person.position ?? '').trim().toLowerCase();
  if (dept.includes('ban kế toán')) {
    return position.includes('ktt') || position.includes('kế toán trưởng') ? 'accountant' : 'accountant_view';
  }
  if (dept.includes('ban tài chính') || dept.includes('tài chính đầu tư')) {
    return 'finance';
  }
  if (position.includes('trưởng ban') || position === 'chánh vp') {
    return 'head';
  }
  return 'staff';
}
