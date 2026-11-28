export interface AppUser {
  id: string;
  name: string;
  role: string;
  dept: string;
  position?: string;
  active?: number | boolean;
  must_change?: number;
}

export interface TaskPerson {
  id: string;
  name: string;
  dept: string;
  position: string;
}

export interface TaskTimelineStep {
  title: string;
  due: string;
  completed?: boolean;
  completed_by?: string;
  completed_by_name?: string;
  completed_at?: string;
}

export interface TaskRecord {
  id: string;
  task_code?: string;
  title: string;
  dept: string;
  owner?: string;
  executor?: string;
  reviewer?: string;
  confirmer?: string;
  assigned_by?: string;
  assigned_by_name?: string;
  assigned_at?: string;
  priority?: 'P1' | 'P2' | 'P3' | 'P4' | string;
  due?: string;
  expected?: string;
  request?: string;
  finance_link?: string;
  period?: 'week' | 'half1' | 'half2' | 'month' | 'quarter' | string;
  status: 'pending' | 'doing' | 'blocked' | 'submitted' | 'accepted' | string;
  result?: string;
  evidence?: string;
  timeline?: TaskTimelineStep[];
  related_depts?: string[];
  completion?: number | string;
  timing?: number | string;
  quality?: number | string;
  work_score?: number | string;
  accepted_by?: string;
  accepted_at?: string;
  review_note?: string;
  source?: string;
  reason?: string;
  critical?: boolean;
  _rev?: number;
  _updated?: string;
}

export interface HandoffParticipant {
  dept: string;
  receiver: string;
  status: 'sent' | 'received' | 'missing' | 'doing' | 'submitted' | 'redo' | string;
  response?: string;
  evidence?: string;
  received_at?: string;
  responded_at?: string;
  responded_by?: string;
}

export interface HandoffRecord {
  id: string;
  title: string;
  sender?: string;
  task_id?: string;
  due?: string;
  request?: string;
  dept?: string;
  receiver?: string;
  response?: string;
  evidence?: string;
  participants?: HandoffParticipant[];
  status: 'draft' | 'sent' | 'doing' | 'waiting_close' | 'closed' | string;
  closed_by?: string;
  closed_at?: string;
  reason?: string;
  _rev?: number;
  _updated?: string;
}

export interface DecisionRecord {
  id: string;
  title: string;
  approver?: string;
  owner?: string;
  dept?: string;
  due?: string;
  execution_due?: string;
  status: 'pending' | 'approved' | 'rejected' | 'closed' | string;
  proposal?: string;
  result?: string;
  evidence?: string;
  decided_by?: string;
  decided_at?: string;
  reason?: string;
  _rev?: number;
  _updated?: string;
}

export interface FinanceRecord {
  id: string;
  title: string;
  entity: string;
  type: 'opening' | 'in' | 'out' | string;
  amount: number;
  date: string;
  owner?: string;
  status: 'pending' | 'uncertain' | 'verified' | 'received' | 'paid' | string;
  condition?: string;
  evidence?: string;
  reason?: string;
  _rev?: number;
  _updated?: string;
}

export interface PersonnelRecord {
  id: string;
  original_id?: string;
  name: string;
  dept: string;
  position: string;
  duties?: string;
  source?: string;
  confirmed?: string;
  confirmed_by?: string;
  confirmed_at?: string;
  source_dept?: string;
  reason?: string;
  _rev?: number;
  _updated?: string;
}

export interface AuditEntry {
  seq: number;
  at: string;
  actor: string;
  action: string;
  kind: string;
  rid: string;
}

export interface AppStateData {
  tasks: TaskRecord[];
  handoffs: HandoffRecord[];
  decisions: DecisionRecord[];
  finance: FinanceRecord[];
  personnel: PersonnelRecord[];
  users: AppUser[];
  task_people: TaskPerson[];
  admin_tasks: TaskRecord[];
  audit: AuditEntry[];
}

export interface StateResponse {
  user: AppUser;
  csrf: string;
  data: AppStateData;
}
