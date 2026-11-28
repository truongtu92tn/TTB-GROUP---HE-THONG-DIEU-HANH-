import { Router } from 'express';
import ExcelJS from 'exceljs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { withConn, withTx, writeAudit } from '../../db/mysql.js';
import { requireAuth } from '../../middleware/auth.js';
import { nowIso, nowVnDateTime, randomHex, stampVnFile } from '../../shared/crypto.js';
import { CASH, KINDS, MANAGERS, taskPrefix } from '../../shared/dept.js';
import { badRequest, forbidden } from '../../shared/errors.js';
import { authorize, nextTaskCode, validateRecord, visible, type AnyRecord } from '../records/recordsService.js';

const FIELD_NAMES: Record<string, string> = {
  id: 'Mã bản ghi',
  task_code: 'Mã công việc',
  title: 'Tên công việc / nội dung',
  name: 'Họ và tên',
  dept: 'Ban / đơn vị',
  owner: 'Người phụ trách',
  executor: 'Người thực hiện',
  reviewer: 'Người nghiệm thu',
  accepted_by: 'Người nghiệm thu thực tế',
  confirmer: 'Người xác nhận',
  assigned_by: 'Người giao việc',
  assigned_at: 'Ngày giao việc',
  due: 'Hạn hoàn thành',
  execution_due: 'Hạn thực hiện',
  priority: 'Mức ưu tiên',
  status: 'Trạng thái',
  expected: 'Sản phẩm / tiêu chuẩn cần đạt',
  result: 'Kết quả thực tế',
  evidence: 'Minh chứng',
  source: 'Nguồn / căn cứ',
  period: 'Kỳ đánh giá',
  critical: 'Việc trọng yếu bắt buộc đạt',
  completion: 'Mức độ hoàn thành (%)',
  quality: 'Điểm chất lượng',
  timing: 'Điểm tiến độ',
  work_score: 'Điểm công việc',
  finance_link: 'Khoản thu / nghĩa vụ liên quan',
  review_period: 'Kỳ đánh giá',
  sender: 'Người gửi',
  receiver: 'Người nhận',
  sent_at: 'Ngày gửi',
  received_at: 'Ngày tiếp nhận',
  approver: 'Người phê duyệt',
  proposal: 'Nội dung đề xuất',
  decision: 'Quyết định',
  decided_by: 'Người quyết định',
  decided_at: 'Thời điểm quyết định',
  type: 'Loại giao dịch',
  entity: 'Pháp nhân',
  date: 'Ngày hạch toán',
  amount: 'Số tiền (VNĐ)',
  account: 'Tài khoản',
  balance: 'Số dư',
  description: 'Diễn giải',
  position: 'Chức danh',
  duties: 'Nhiệm vụ được phân công',
  source_dept: 'Bộ phận nguồn',
  confirmed: 'Tình trạng xác nhận',
  created: 'Ngày tạo',
  updated: 'Ngày cập nhật',
  'Cập nhật': 'Ngày cập nhật',
  'Mã bản ghi': 'Mã bản ghi',
  seq: 'Số thứ tự',
  at: 'Thời gian thao tác',
  actor: 'Người thao tác',
  action: 'Hành động',
  kind: 'Phân hệ',
  rid: 'Mã đối tượng',
  'Chỉ tiêu': 'Chỉ tiêu',
  'Số lượng': 'Số lượng',
};

const VALUE_NAMES: Record<string, string> = {
  pending: 'Chưa làm',
  doing: 'Đang thực hiện',
  blocked: 'Tạm dừng theo chỉ đạo',
  submitted: 'Đã hoàn thành',
  accepted: 'Đã hoàn thành',
  sent: 'Đã gửi',
  received: 'Đã tiếp nhận',
  missing: 'Thiếu / cần bổ sung',
  closed: 'Đã đóng',
  approved: 'Đã phê duyệt',
  rejected: 'Từ chối',
  verified: 'Đã xác nhận',
  uncertain: 'Chưa xác định',
  paid: 'Đã thanh toán',
  opening: 'Số dư đầu kỳ',
  in: 'Thu',
  out: 'Chi',
  P1: 'P1 - Khẩn cấp',
  P2: 'P2 - Quan trọng',
  P3: 'P3 - Bình thường',
  P4: 'P4 - Thấp',
  tasks: 'Công việc trọng tâm',
  finance: 'Dòng tiền và nghĩa vụ',
  handoffs: 'Phối hợp liên ban',
  decisions: 'Nhật ký quyết định',
  personnel: 'Nhân sự và phân công',
};

function reportLabel(key: string): string {
  if (key in FIELD_NAMES) return FIELD_NAMES[key];
  const s = key.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function reportValue(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Có' : 'Không';
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  if (str in VALUE_NAMES) return VALUE_NAMES[str];
  return typeof val === 'number' ? val : str;
}

function reportColumns(data: AnyRecord[]): string[] {
  const cols: string[] = [];
  for (const item of data) {
    for (const k of Object.keys(item)) {
      if (!cols.includes(k)) cols.push(k);
    }
  }
  return cols;
}

function parseExcelDateTime(v: unknown, defaultHour = '17:00'): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}T${pad(v.getHours())}:${pad(v.getMinutes())}`;
  }
  const txt = String(v ?? '').trim();
  if (!txt) return '';

  const vnFull = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(txt);
  if (vnFull) {
    return `${vnFull[3]}-${vnFull[2].padStart(2, '0')}-${vnFull[1].padStart(2, '0')}T${vnFull[4].padStart(2, '0')}:${vnFull[5]}`;
  }
  const vnDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(txt);
  if (vnDate) {
    return `${vnDate[3]}-${vnDate[2].padStart(2, '0')}-${vnDate[1].padStart(2, '0')}T${defaultHour}`;
  }
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt);
  if (isoDate) {
    return `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}T${defaultHour}`;
  }
  const isoDt = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(txt);
  if (isoDt) {
    return `${isoDt[1]}-${isoDt[2]}-${isoDt[3]}T${isoDt[4]}:${isoDt[5]}`;
  }
  return '';
}

function checkValidIsoDateParam(val: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) throw badRequest('Định dạng ngày không hợp lệ (YYYY-MM-DD).');
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw badRequest('Ngày lọc không hợp lệ.');
  }
}

export function createReportsRouter(pool: Pool): Router {
  const router = Router();
  const auth = requireAuth(pool);

  router.get('/task-code-preview', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.must_change) {
        next(forbidden('Đổi mật khẩu lần đầu trước khi sử dụng.'));
        return;
      }
      const dept = String(req.query.dept || '');
      const task_code = await withConn(pool, (c) => nextTaskCode(c, dept, false));
      res.json({ task_code });
    } catch (err) {
      next(err);
    }
  });

  router.get('/task-import-template.xlsx', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.must_change) {
        next(forbidden('Đổi mật khẩu lần đầu trước khi tải mẫu.'));
        return;
      }
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('NHAP_CONG_VIEC');
      const headers = [
        'STT',
        'Mã công việc (để trống)',
        'Tên công việc',
        'Mã bộ phận',
        'Người phụ trách',
        'Người thực hiện',
        'Ngày giao việc',
        'Hạn hoàn thành',
        'Ưu tiên',
        'Nội dung yêu cầu',
        'Kết quả cần đạt',
        'Chu kỳ',
      ];
      ws.addRow(headers);

      const now = new Date();
      const startDt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
      const endDt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 0, 0);
      ws.addRow([
        1,
        '',
        'Ví dụ: Hoàn thiện báo cáo dòng tiền 7 ngày',
        'TCDT',
        'Họ tên người phụ trách',
        'Họ tên người thực hiện',
        startDt,
        endDt,
        'P2',
        'Mô tả yêu cầu, phạm vi và đầu việc',
        'Báo cáo hoàn chỉnh được lãnh đạo xác nhận',
        'week',
      ]);

      ws.views = [{ state: 'frozen', ySplit: 1, showGridLines: false }];
      ws.autoFilter = 'A1:L2';
      const widths = [8, 23, 42, 16, 26, 26, 21, 21, 13, 65, 55, 15];
      widths.forEach((w, i) => {
        ws.getColumn(i + 1).width = w;
      });
      const headerRow = ws.getRow(1);
      headerRow.height = 32;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B35' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      });
      const sampleRow = ws.getRow(2);
      sampleRow.height = 58;
      sampleRow.eachCell((cell) => {
        cell.alignment = { vertical: 'top', wrapText: true };
      });
      ws.getCell('G2').numFmt = 'dd/mm/yyyy hh:mm';
      ws.getCell('H2').numFmt = 'dd/mm/yyyy hh:mm';
      for (let r = 2; r <= 500; r++) {
        ws.getCell(`I${r}`).dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: ['"P1,P2,P3,P4"'],
        };
      }

      const info = wb.addWorksheet('HUONG_DAN');
      info.addRow(['HƯỚNG DẪN NHẬP CÔNG VIỆC HÀNG LOẠT']);
      const notes = [
        'Chỉ nhập dữ liệu trong sheet NHAP_CONG_VIEC; giữ nguyên tên và thứ tự 12 cột.',
        'Mỗi dòng là một công việc. Có thể xóa dòng ví dụ trước khi nhập.',
        'Mã công việc để trống; máy chủ tự cấp mã duy nhất khi nhập.',
        'Mã bộ phận: LD, TCDT, KT, KD, QLDA, PC, HCNS, DVTV.',
        'Người phụ trách và Người thực hiện có thể để trống hoặc ghi tên chưa có trong danh mục; hệ thống vẫn nhập và người giao việc bổ sung sau.',
        'Ngày giao việc và Hạn hoàn thành dùng định dạng ngày giờ Excel.',
        'Ưu tiên: P1, P2, P3 hoặc P4. Chu kỳ: week, half1, half2, month, quarter.',
        'Hạn hoàn thành và Kết quả cần đạt là bắt buộc. Người phụ trách/Người thực hiện không bắt buộc ở bước nhập; người giao việc có thể bổ sung sau. Tệp .xlsx tối đa 10 MB.',
        'Hệ thống kiểm tra toàn bộ file trước; nếu có lỗi sẽ không nhập dòng nào.',
      ];
      notes.forEach((n) => info.addRow([n]));
      info.getColumn(1).width = 115;
      info.eachRow((row) => {
        row.eachCell((cell) => {
          cell.alignment = { wrapText: true, vertical: 'top' };
        });
      });

      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=TTB_Mau_nhap_cong_viec_hang_loat.xlsx');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  router.post('/import-tasks', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.role === 'cthdcv') {
        throw badRequest('Tài khoản CTHĐCV chỉ có quyền xem và giám sát; không được thay đổi dữ liệu nghiệp vụ.');
      }
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');

      const raw = String(req.body?.file_base64 || '');
      if (!raw || raw.length > 14_000_000) {
        throw badRequest('Tệp Excel rỗng hoặc vượt dung lượng cho phép (tối đa 10 MB).');
      }
      let blob: Buffer;
      try {
        blob = Buffer.from(raw, 'base64');
      } catch {
        throw badRequest('Không đọc được file Excel. Hãy dùng định dạng .xlsx và đúng mẫu TTB Group.');
      }
      if (blob.length === 0 || blob.length > 10 * 1024 * 1024) {
        throw badRequest('Tệp Excel rỗng hoặc vượt dung lượng 10 MB.');
      }

      const wb = new ExcelJS.Workbook();
      try {
        await wb.xlsx.load(blob as unknown as ArrayBuffer);
      } catch {
        throw badRequest('Không đọc được file Excel. Hãy dùng định dạng .xlsx và đúng mẫu TTB Group.');
      }

      const sh = wb.getWorksheet('NHAP_CONG_VIEC');
      if (!sh) {
        throw badRequest('Thiếu sheet NHAP_CONG_VIEC. Hãy tải mẫu Excel tại màn hình Công việc trọng tâm.');
      }

      const newHeaders = [
        'STT',
        'Mã công việc (để trống)',
        'Tên công việc',
        'Mã bộ phận',
        'Người phụ trách',
        'Người thực hiện',
        'Ngày giao việc',
        'Hạn hoàn thành',
        'Ưu tiên',
        'Nội dung yêu cầu',
        'Kết quả cần đạt',
        'Chu kỳ',
      ];
      const oldHeaders = [
        'STT',
        'Mã công việc (để trống)',
        'Tên công việc',
        'Mã bộ phận',
        'Người chủ trì',
        'Người xác nhận',
        'Ngày giao việc',
        'Hạn hoàn thành',
        'Ưu tiên',
        'Nội dung yêu cầu',
        'Kết quả cần đạt',
        'Chu kỳ',
      ];

      const row1 = sh.getRow(1);
      const headers = Array.from({ length: 12 }, (_, idx) => {
        const val = row1.getCell(idx + 1).value;
        return String(val ?? '').trim();
      });
      const schema =
        JSON.stringify(headers) === JSON.stringify(newHeaders)
          ? 'new'
          : JSON.stringify(headers) === JSON.stringify(oldHeaders)
            ? 'legacy'
            : '';
      if (!schema) {
        throw badRequest('Tên cột hoặc thứ tự cột không đúng. Hãy tải mẫu Excel mới ngay tại màn hình Công việc trọng tâm.');
      }

      const confirm = Boolean(req.body?.confirm);

      const outcome = await withTx(pool, async (c) => {
        const people = new Map<string, string>();
        const [pRows] = await c.execute<RowDataPacket[]>("SELECT id, payload FROM records WHERE kind = 'personnel'");
        for (const prow of pRows) {
          const person = JSON.parse(prow.payload) as AnyRecord;
          const pName = String(person.name || '').trim().toLowerCase();
          if (pName) people.set(pName, String(prow.id));
          people.set(String(prow.id).trim().toLowerCase(), String(prow.id));
        }
        const [uRows] = await c.execute<RowDataPacket[]>('SELECT id, name FROM users WHERE active = 1');
        for (const usr of uRows) {
          const uName = String(usr.name || '').trim().toLowerCase();
          if (uName) people.set(uName, String(usr.id));
          people.set(String(usr.id).trim().toLowerCase(), String(usr.id));
        }

        const depts: Record<string, string> = {
          LD: 'Lãnh đạo',
          TCDT: 'Ban Tài chính Đầu tư',
          KT: 'Ban Kế toán',
          KD: 'Ban Kinh doanh',
          QLDA: 'Ban QLDA',
          PC: 'Pháp chế',
          HCNS: 'Hành chính Nhân sự',
          DVTV: 'Dịch vụ',
        };
        const periods = new Set(['week', 'half1', 'half2', 'month', 'quarter']);

        const parsed: Array<{ rec: AnyRecord; lineno: number }> = [];
        const errors: string[] = [];
        const nextCodes = new Map<string, number>();

        for (let lineno = 2; lineno <= sh.rowCount; lineno++) {
          const row = sh.getRow(lineno);
          const vals = Array.from({ length: 12 }, (_, idx) => {
            const v = row.getCell(idx + 1).value;
            if (v && typeof v === 'object' && 'result' in v) return (v as { result: unknown }).result;
            if (v && typeof v === 'object' && 'text' in v) return (v as { text: unknown }).text;
            return v;
          });
          const title = String(vals[2] ?? '').trim();
          if (!title) continue;

          const code = String(vals[3] ?? '').trim().split(' - ')[0].toUpperCase();
          const dept = depts[code];
          if (!dept) {
            errors.push(`Dòng ${lineno}: mã bộ phận không hợp lệ (dùng LD/TCDT/KT/KD/QLDA/PC/HCNS/DVTV).`);
            continue;
          }

          let ownerName = '';
          let executorName = '';
          let confirmer = '';
          if (schema === 'new') {
            ownerName = String(vals[4] ?? '').trim();
            executorName = String(vals[5] ?? '').trim();
          } else {
            ownerName = u.id;
            executorName = String(vals[4] ?? '').trim();
            confirmer = people.get(String(vals[5] ?? '').trim().toLowerCase()) || '';
          }

          const owner = ownerName ? people.get(ownerName.toLowerCase()) || '' : '';
          const executor = executorName ? people.get(executorName.toLowerCase()) || '' : '';
          const unresolved: string[] = [];
          if (ownerName && !owner) unresolved.push(`Người phụ trách cần đối chiếu: ${ownerName}`);
          if (executorName && !executor) unresolved.push(`Người thực hiện cần đối chiếu: ${executorName}`);

          const assigned = parseExcelDateTime(vals[6], '08:00') || nowVnDateTime();
          const due = parseExcelDateTime(vals[7], '17:00');
          const priority = String(vals[8] || 'P2').trim().toUpperCase();
          const period = String(vals[11] || 'week').trim().toLowerCase();

          if (!due) {
            errors.push(`Dòng ${lineno}: hạn hoàn thành không hợp lệ.`);
            continue;
          }
          if (!['P1', 'P2', 'P3', 'P4'].includes(priority)) {
            errors.push(`Dòng ${lineno}: ưu tiên phải là P1/P2/P3/P4.`);
            continue;
          }
          if (!periods.has(period)) {
            errors.push(`Dòng ${lineno}: chu kỳ phải là week/half1/half2/month/quarter.`);
            continue;
          }

          const reqText = String(vals[9] ?? '').trim();
          let rec: AnyRecord = {
            id: randomHex(10),
            title,
            dept,
            owner,
            executor,
            confirmer,
            assigned_at: assigned,
            due,
            priority,
            request: reqText + (unresolved.length > 0 ? `\n\nTHÔNG TIN CẦN BỔ SUNG: ${unresolved.join('; ')}` : ''),
            expected: String(vals[10] ?? '').trim(),
            period,
            status: 'pending',
            result: '',
            evidence: '',
            source: 'Nhập từ Excel',
            assigned_by: u.id,
          };

          if (!rec.expected) {
            errors.push(`Dòng ${lineno}: thiếu Kết quả cần đạt.`);
            continue;
          }

          try {
            if (u.role === 'head') {
              for (const [personId, caption] of [
                [owner, 'Người phụ trách'],
                [executor, 'Người thực hiện'],
              ] as const) {
                if (!personId) continue;
                const [ud] = await c.execute<RowDataPacket[]>('SELECT dept FROM users WHERE id = ?', [personId]);
                let pDept = ud[0]?.dept as string | undefined;
                if (pDept === undefined) {
                  const [pr] = await c.execute<RowDataPacket[]>(
                    "SELECT payload FROM records WHERE kind = 'personnel' AND id = ?",
                    [personId],
                  );
                  if (pr.length > 0) pDept = JSON.parse(pr[0].payload).dept || '';
                }
                if (pDept === undefined || pDept !== u.dept) {
                  throw badRequest(`${caption} không thuộc ban của bạn.`);
                }
              }
            }
            rec = await authorize(c, u, 'tasks', rec, null);
            await validateRecord(c, 'tasks', rec);

            const prefix = taskPrefix(dept);
            if (!nextCodes.has(prefix)) {
              const first = await nextTaskCode(c, dept, true);
              nextCodes.set(prefix, Number(first.split('-').pop() || '1'));
            }
            const seq = nextCodes.get(prefix)!;
            rec.task_code = `${prefix}-${String(seq).padStart(3, '0')}`;
            nextCodes.set(prefix, seq + 1);
            parsed.push({ rec, lineno });
          } catch (ex) {
            errors.push(`Dòng ${lineno}: ${(ex as Error).message}`);
          }
        }

        if (errors.length > 0) {
          throw badRequest('Có lỗi trong file; chưa nhập dòng nào.', 'LOI_IMPORT_EXCEL', errors.slice(0, 100));
        }
        if (parsed.length === 0) {
          throw badRequest('Không có dòng công việc hợp lệ để nhập.');
        }
        if (!confirm) {
          return { ok: true, valid_count: parsed.length, created: 0, preview: true };
        }
        const ts = nowIso();
        for (const { rec } of parsed) {
          await c.execute('INSERT INTO records (id, kind, payload, rev, updated) VALUES (?, ?, ?, 1, ?)', [
            rec.id,
            'tasks',
            JSON.stringify(rec),
            ts,
          ]);
          await writeAudit(c, u.id, 'import_create', 'tasks', rec.id, null, rec);
        }
        return { ok: true, created: parsed.length, errors: [] };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  router.get(['/export-module.xlsx', '/export-module.docx'], auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.must_change) {
        next(forbidden('Đổi mật khẩu lần đầu trước khi xuất báo cáo.'));
        return;
      }

      const kind = String(req.query.kind || '');
      const names: Record<string, string> = {
        tasks: 'Báo cáo công việc theo hạn hoàn thành',
        finance: 'Dòng tiền và nghĩa vụ',
        handoffs: 'Phối hợp liên ban',
        decisions: 'Nhật ký quyết định',
        personnel: 'Nhân sự và phân công',
        kpi: 'KPI công việc',
        audit: 'Nhật ký thao tác',
      };
      if (!(kind in names)) {
        throw badRequest('Phân hệ xuất báo cáo không hợp lệ.');
      }

      const dateFrom = String(req.query.from || '');
      const dateTo = String(req.query.to || '');
      if (kind === 'tasks' || kind === 'kpi') {
        if (dateFrom) checkValidIsoDateParam(dateFrom);
        if (dateTo) checkValidIsoDateParam(dateTo);
        if (dateFrom && dateTo && dateFrom > dateTo) {
          throw badRequest('Ngày bắt đầu không được sau ngày kết thúc.');
        }
      }

      const rows = await withConn<AnyRecord[]>(pool, async (c) => {
        const list: AnyRecord[] = [];
        if (KINDS.has(kind) || kind === 'kpi') {
          const sourceKind = kind === 'kpi' ? 'tasks' : kind;
          const [recRows] = await c.execute<RowDataPacket[]>(
            'SELECT id, payload, updated FROM records WHERE kind = ? ORDER BY updated DESC',
            [sourceKind],
          );
          for (const recRow of recRows) {
            const rec = JSON.parse(recRow.payload) as AnyRecord;
            if (!visible(u, sourceKind, rec)) continue;
            if (sourceKind === 'tasks') {
              const taskDate = String(rec.due || '').slice(0, 10);
              if (dateFrom && (!taskDate || taskDate < dateFrom)) continue;
              if (dateTo && (!taskDate || taskDate > dateTo)) continue;
            }
            const clean: AnyRecord = {};
            for (const [k, v] of Object.entries(rec)) {
              if (!['password', 'pw', 'salt', 'csrf', 'token', '_rev'].includes(k)) {
                clean[k] = v;
              }
            }
            clean['Mã bản ghi'] = sourceKind === 'tasks' ? (clean.task_code || clean.id || '') : (clean.id || '');
            delete clean.task_code;
            clean['Cập nhật'] = recRow.updated;
            list.push(clean);
          }
        } else if (kind === 'audit') {
          if (!MANAGERS.has(u.role) && !['admin', 'coordinator', 'cthdcv'].includes(u.role)) {
            throw forbidden('Tài khoản không có quyền xuất nhật ký thao tác.');
          }
          const [aRows] = await c.execute<RowDataPacket[]>(
            'SELECT seq, at, actor, action, kind, rid FROM audit ORDER BY seq DESC LIMIT 300',
          );
          for (const a of aRows) {
            if (a.kind !== 'finance' || CASH.has(u.role)) list.push({ ...a });
          }
        }

        if (kind === 'kpi') {
          const counts: Record<string, number> = { 'Tổng số công việc': list.length };
          const statusMap: Record<string, string> = {
            pending: 'Chưa làm',
            doing: 'Đang thực hiện',
            blocked: 'Tạm dừng theo chỉ đạo',
            submitted: 'Đã hoàn thành',
            accepted: 'Đã hoàn thành',
          };
          for (const [code, label] of Object.entries(statusMap)) {
            counts[label] = list.filter((r) => r.status === code).length;
          }
          for (const pr of ['P1', 'P2', 'P3', 'P4']) {
            counts[`Ưu tiên ${pr}`] = list.filter((r) => r.priority === pr).length;
          }
          return Object.entries(counts).map(([k, v]): AnyRecord => ({ 'Chỉ tiêu': k, 'Số lượng': v }));
        }
        return list;
      });

      const title = names[kind];
      const stamp = stampVnFile();
      const nowStr = new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'short',
        timeStyle: 'medium',
      }).format(new Date());
      const keys = reportColumns(rows);

      if (req.path.endsWith('.xlsx')) {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet(kind.slice(0, 31));
        ws.addRow([`BÁO CÁO ${title.toUpperCase()}`]);
        ws.addRow(['Thời điểm xuất', nowStr]);
        ws.addRow(['Tài khoản xuất', `${u.id} - ${u.name}`]);
        ws.addRow([]);
        if (keys.length > 0) {
          ws.addRow(keys.map(reportLabel));
          for (const rec of rows) {
            ws.addRow(keys.map((k) => reportValue(rec[k])));
          }
          ws.getRow(5).eachCell((cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF127160' } };
            cell.alignment = { wrapText: true, vertical: 'middle' };
          });
        }
        ws.getRow(1).eachCell((cell) => {
          cell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B35' } };
        });
        ws.views = [{ state: 'frozen', ySplit: keys.length > 0 ? 5 : 1, showGridLines: false }];
        ws.columns.forEach((col) => {
          let maxLen = 12;
          col.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
            if (rowNum <= 100) maxLen = Math.max(maxLen, String(cell.value ?? '').length);
          });
          col.width = Math.min(42, maxLen + 2);
        });

        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        const filename = `TTB_Bao_cao_${kind}_${stamp}.xlsx`;
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(buf.length));
        res.send(buf);
      } else {
        const children: Array<Paragraph | Table> = [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'TTB GROUP', bold: true, size: 32 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: `BÁO CÁO ${title.toUpperCase()}`, bold: true, size: 28 })],
          }),
          new Paragraph({ children: [new TextRun({ text: `Thời điểm xuất: ${nowStr}`, size: 20 })] }),
          new Paragraph({ children: [new TextRun({ text: `Tài khoản xuất: ${u.id} - ${u.name}`, size: 20 })] }),
          new Paragraph({ text: '' }),
        ];

        if (keys.length > 0) {
          const border = { style: BorderStyle.SINGLE, size: 4, color: 'CBD7CE' };
          const headerRow = new TableRow({
            children: keys.map(
              (k) =>
                new TableCell({
                  shading: { type: ShadingType.CLEAR, fill: 'DDECE7' },
                  width: { size: 2400, type: WidthType.DXA },
                  children: [new Paragraph({ children: [new TextRun({ text: reportLabel(k), bold: true, size: 18 })] })],
                }),
            ),
          });
          const bodyRows = rows.map(
            (rec) =>
              new TableRow({
                children: keys.map(
                  (k) =>
                    new TableCell({
                      width: { size: 2400, type: WidthType.DXA },
                      children: [
                        new Paragraph({ children: [new TextRun({ text: String(reportValue(rec[k])), size: 18 })] }),
                      ],
                    }),
                ),
              }),
          );
          children.push(
            new Table({
              borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
              rows: [headerRow, ...bodyRows],
            }),
          );
        } else {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Chưa có dữ liệu trong phân hệ này hoặc tài khoản không có bản ghi trong phạm vi được phép xem.',
                  size: 20,
                }),
              ],
            }),
          );
        }
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Báo cáo được trích xuất theo quyền truy cập của tài khoản đăng nhập.',
                size: 20,
              }),
            ],
          }),
        );

        const doc = new Document({
          sections: [
            {
              properties: {
                page: {
                  size: { width: 11906, height: 16838 },
                  margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
                },
              },
              children,
            },
          ],
        });
        const buf = await Packer.toBuffer(doc);
        const filename = `TTB_Bao_cao_${kind}_${stamp}.docx`;
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(buf.length));
        res.send(buf);
      }
    } catch (err) {
      next(err);
    }
  });

  router.get('/export.xlsx', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.must_change) {
        next(forbidden('Đổi mật khẩu lần đầu trước khi xuất báo cáo.'));
        return;
      }

      const data = await withConn(pool, async (c) => {
        const state: Record<string, AnyRecord[]> = {
          tasks: [],
          handoffs: [],
          decisions: [],
          finance: [],
          personnel: [],
        };
        const [recRows] = await c.execute<RowDataPacket[]>('SELECT id, kind, payload, updated FROM records');
        const pMap = new Map<string, string>();
        for (const r of recRows) {
          if (r.kind === 'personnel') {
            pMap.set(String(r.id), String(JSON.parse(r.payload).name || ''));
          }
        }
        const [tAudits] = await c.execute<RowDataPacket[]>(
          "SELECT rid, actor FROM audit WHERE kind = 'tasks' AND action IN ('create', 'import_create') ORDER BY seq ASC",
        );
        const actorMap = new Map<string, string>();
        for (const a of tAudits) {
          if (!actorMap.has(String(a.rid))) actorMap.set(String(a.rid), String(a.actor));
        }

        for (const row of recRows) {
          const rec = JSON.parse(row.payload) as AnyRecord;
          if (row.kind === 'tasks') {
            if (!rec.assigned_by) rec.assigned_by = actorMap.get(String(row.id)) || '';
            if (rec.assigned_by) {
              rec.assigned_by_name = pMap.get(String(rec.assigned_by)) || 'Chưa đối chiếu hồ sơ nhân sự';
            }
          }
          if (visible(u, row.kind, rec)) {
            rec._updated = row.updated;
            state[row.kind]?.push(rec);
          }
        }

        const auditRows: AnyRecord[] = [];
        if (MANAGERS.has(u.role) || ['admin', 'coordinator'].includes(u.role)) {
          const [aRows] = await c.execute<RowDataPacket[]>(
            'SELECT seq, at, actor, action, kind, rid FROM audit ORDER BY seq DESC LIMIT 300',
          );
          for (const a of aRows) {
            if (a.kind !== 'finance' || CASH.has(u.role)) auditRows.push({ ...a });
          }
        }

        let adminTasks: AnyRecord[] = [];
        let usersList: RowDataPacket[] = [];
        if (u.role === 'admin') {
          const [atRows] = await c.execute<RowDataPacket[]>(
            "SELECT id, payload, updated FROM records WHERE kind = 'tasks' ORDER BY updated DESC",
          );
          adminTasks = atRows.map((r) => ({ ...JSON.parse(r.payload), id: r.id, updated: r.updated }));
          const [usRows] = await c.execute<RowDataPacket[]>(
            'SELECT id, name, role, dept, position, active FROM users ORDER BY id',
          );
          usersList = usRows;
        }
        return { state, auditRows, adminTasks, usersList };
      });

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Tong quan');
      const nowStr = new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'short',
        timeStyle: 'medium',
      }).format(new Date());
      ws.addRow(['BÁO CÁO HỆ THỐNG TTB GROUP']);
      ws.addRow(['Thời điểm xuất', nowStr]);
      ws.addRow(['Tài khoản xuất', u.id]);
      ws.addRow(['Họ tên', u.name]);
      ws.addRow(['Vai trò', u.role]);
      ws.addRow([]);
      ws.addRow(['PHÂN HỆ', 'SỐ BẢN GHI']);
      const labels: Record<string, string> = {
        tasks: 'Công việc trọng tâm',
        finance: 'Dòng tiền & nghĩa vụ',
        handoffs: 'Phối hợp liên ban',
        decisions: 'Nhật ký quyết định',
        personnel: 'Nhân sự & phân công',
      };
      for (const [k, lbl] of Object.entries(labels)) {
        ws.addRow([lbl, data.state[k].length]);
      }
      if (data.auditRows.length > 0) ws.addRow(['Lịch sử thao tác', data.auditRows.length]);

      const taskRows = u.role === 'admin' ? data.adminTasks : data.state.tasks;
      const kpi = wb.addWorksheet('KPI cong viec');
      kpi.addRow(['CHỈ TIÊU', 'SỐ LƯỢNG']);
      kpi.addRow(['Tổng số công việc', taskRows.length]);
      for (const [st, lbl] of [
        ['pending', 'Chưa làm'],
        ['doing', 'Đang thực hiện'],
        ['blocked', 'Tạm dừng theo chỉ đạo'],
        ['submitted', 'Đã hoàn thành'],
        ['accepted', 'Đã hoàn thành'],
      ]) {
        kpi.addRow([lbl, taskRows.filter((r) => r.status === st).length]);
      }
      for (const pr of ['P1', 'P2', 'P3']) {
        kpi.addRow([`Ưu tiên ${pr}`, taskRows.filter((r) => r.priority === pr).length]);
      }

      const excluded = new Set(['_rev', 'password', 'pw', 'salt', 'csrf', 'token']);
      for (const [key, sheetTitle] of [
        ['tasks', 'Cong viec'],
        ['finance', 'Dong tien'],
        ['handoffs', 'Phoi hop'],
        ['decisions', 'Quyet dinh'],
        ['personnel', 'Nhan su'],
      ]) {
        const rows = data.state[key];
        if (!rows.length) continue;
        const keys: string[] = [];
        for (const rec of rows) {
          for (const col of Object.keys(rec)) {
            if (!excluded.has(col) && !keys.includes(col)) keys.push(col);
          }
        }
        const sh = wb.addWorksheet(sheetTitle);
        sh.addRow(keys);
        for (const rec of rows) {
          sh.addRow(
            keys.map((col) => {
              const val = rec[col];
              if (val === null || val === undefined) return '';
              if (typeof val === 'object') return JSON.stringify(val);
              return val;
            }),
          );
        }
      }

      if (u.role === 'admin' && data.usersList.length > 0) {
        const sh = wb.addWorksheet('Tai khoan');
        sh.addRow(['TÀI KHOẢN', 'HỌ TÊN', 'VAI TRÒ', 'BAN / ĐƠN VỊ', 'CHỨC DANH', 'ĐANG HOẠT ĐỘNG']);
        for (const usr of data.usersList) {
          sh.addRow([usr.id, usr.name, usr.role, usr.dept, usr.position, usr.active]);
        }
      }
      if (u.role === 'admin' && data.adminTasks.length > 0) {
        const keys: string[] = [];
        for (const rec of data.adminTasks) {
          for (const col of Object.keys(rec)) {
            if (!['password', 'pw', 'salt'].includes(col) && !keys.includes(col)) keys.push(col);
          }
        }
        const sh = wb.addWorksheet('Quan tri cong viec');
        sh.addRow(keys);
        for (const rec of data.adminTasks) {
          sh.addRow(
            keys.map((k) => {
              const v = rec[k];
              if (v === null || v === undefined) return '';
              if (typeof v === 'object') return JSON.stringify(v);
              return v;
            }),
          );
        }
      }
      if (data.auditRows.length > 0) {
        const sh = wb.addWorksheet('Nhat ky thao tac');
        const keys = ['seq', 'at', 'actor', 'action', 'kind', 'rid'];
        sh.addRow(keys);
        for (const rec of data.auditRows) sh.addRow(keys.map((k) => rec[k] ?? ''));
      }

      wb.worksheets.forEach((sh) => {
        sh.views = [{ state: 'frozen', ySplit: 1, showGridLines: false }];
        const r1 = sh.getRow(1);
        r1.height = 28;
        r1.eachCell((cell) => {
          cell.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B35' } };
          cell.alignment = { vertical: 'middle', wrapText: true };
        });
        sh.columns.forEach((col) => {
          let maxLen = 10;
          col.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
            if (rowNum <= 100) maxLen = Math.max(maxLen, String(cell.value ?? '').length);
          });
          col.width = Math.min(42, maxLen + 2);
        });
      });

      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      const filename = `TTB_Bao_cao_tong_hop_${stampVnFile()}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
