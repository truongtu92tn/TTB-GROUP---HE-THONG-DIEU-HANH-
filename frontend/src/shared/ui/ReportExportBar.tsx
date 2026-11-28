import { DownloadOutlined } from '@ant-design/icons';
import { Button, DatePicker, Space, Typography } from 'antd';
import type dayjs from 'dayjs';
import { useState } from 'react';
import { apiUrl } from '../../shared/api/client';

interface Props {
  kind: 'tasks' | 'finance' | 'handoffs' | 'decisions' | 'personnel' | 'kpi' | 'audit';
  showDateFilter?: boolean;
}

export function ReportExportBar({ kind, showDateFilter = false }: Props) {
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const buildHref = (ext: 'xlsx' | 'docx') => {
    const params = new URLSearchParams({ kind });
    if (showDateFilter) {
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
    }
    return `${apiUrl(`export-module.${ext}`)}?${params.toString()}`;
  };

  return (
    <Space wrap size={8}>
      {showDateFilter && (
        <>
          <DatePicker
            placeholder="Từ ngày"
            format="YYYY-MM-DD"
            onChange={(_d: dayjs.Dayjs | null, str: string | string[]) =>
              setFromDate(typeof str === 'string' ? str : '')
            }
          />
          <DatePicker
            placeholder="Đến ngày"
            format="YYYY-MM-DD"
            onChange={(_d: dayjs.Dayjs | null, str: string | string[]) =>
              setToDate(typeof str === 'string' ? str : '')
            }
          />
        </>
      )}
      <Button icon={<DownloadOutlined />} href={buildHref('xlsx')}>
        Xuất Excel
      </Button>
      <Button icon={<DownloadOutlined />} href={buildHref('docx')}>
        Xuất Word
      </Button>
      {showDateFilter && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Bao gồm mọi trạng thái; lọc theo hạn hoàn thành
        </Typography.Text>
      )}
    </Space>
  );
}
