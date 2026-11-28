export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: string[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function badRequest(message: string, code = 'DU_LIEU_KHONG_HOP_LE', details?: string[]): AppError {
  return new AppError(400, code, message, details);
}

export function unauthorized(message = 'Cần đăng nhập.', code = 'CHUA_XAC_THUC'): AppError {
  return new AppError(401, code, message);
}

export function forbidden(message = 'Không có quyền thực hiện.', code = 'KHONG_DU_QUYEN'): AppError {
  return new AppError(403, code, message);
}

export function conflict(message = 'Người khác đã cập nhật. Tải lại và kiểm tra trước khi sửa.', code = 'XUNG_DOT_PHIEN_BAN'): AppError {
  return new AppError(409, code, message);
}
