export const COLUMN_TYPES = [
  'text',
  'textarea',
  'category',
  'status',
  'number',
  'currency',
  'date',
  'deadline_date',
  'reminder_date',
  'cycle',
  'boolean',
  'url',
] as const;

export type ColumnType = (typeof COLUMN_TYPES)[number];

export const COLUMN_TYPE_META: Record<
  ColumnType,
  { label: string; description: string; supportsGantt: boolean }
> = {
  text: { label: 'Teks Singkat', description: 'Teks satu baris', supportsGantt: false },
  textarea: { label: 'Catatan / Deskripsi', description: 'Teks panjang multi-baris', supportsGantt: false },
  category: { label: 'Kategori / Hotel / Bank', description: 'Teks dengan autocomplete nilai unik', supportsGantt: false },
  status: { label: 'Status', description: 'Status dengan badge warna', supportsGantt: false },
  number: { label: 'Angka', description: 'Format angka ribuan (1.250)', supportsGantt: false },
  currency: { label: 'Jumlah / Biaya (Rp)', description: 'Nominal Rupiah (Rp 15.000.000)', supportsGantt: false },
  date: { label: 'Tanggal', description: 'Tanggal umum (bisa masuk Timeline)', supportsGantt: true },
  deadline_date: { label: 'Due Date / Target', description: 'Tanggal jatuh tempo / target (alert bila belum lunas)', supportsGantt: true },
  reminder_date: { label: 'Reminder / Jatuh Tempo', description: 'Pin pengingat berlabel di Timeline', supportsGantt: true },
  cycle: { label: 'Periode / Siklus', description: 'Monthly, Quarterly, Semi-Annual, Yearly, One-Time', supportsGantt: false },
  boolean: { label: 'Ya / Tidak', description: 'Pilihan biner Ya atau Tidak', supportsGantt: false },
  url: { label: 'Tautan (URL)', description: 'Tautan http:// atau https:// aman', supportsGantt: false },
};

export const STATUS_PRESETS = [
  'Belum Bayar',
  'Sudah Bayar',
  'Active',
  'In Progress',
  'Pending',
  'On Hold',
  'Done',
  'Expired',
  'Cancelled',
] as const;

export const BANK_PRESETS = [
  'Bank Mandiri',
  'BNI',
  'BRI',
  'BCA',
  'BTN',
  'BSI',
] as const;

export const CYCLE_PRESETS = [
  'Monthly',
  'Quarterly',
  'Semi-Annual',
  'Yearly',
  'One-Time',
] as const;

export type UserRole = 'super_admin' | 'editor' | 'viewer';
export type AccessScope = 'all' | 'tables' | 'custom';
export type RowHighlight = '' | 'orange' | 'blue';

export interface MasterTable {
  id: string;
  slug: string;
  name: string;
  description: string;
  primary_col_label: string;
  sort_order: number;
  is_default: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  record_count?: number;
}

export interface TableColumn {
  id: string;
  master_table_id: string;
  col_key: string;
  label: string;
  col_type: ColumnType;
  sort_order: number;
  is_visible: boolean;
  show_in_gantt: boolean;
  is_core: boolean;
  created_at: string;
  updated_at: string;
}

export interface RecordValue {
  id: string;
  record_id: string;
  column_id: string;
  value_text: string | null;
  is_closed: boolean;
  updated_at: string;
}

export interface RecordItem {
  id: string;
  master_table_id: string;
  title: string;
  row_highlight: RowHighlight;
  is_closed: boolean;
  closed_date: string | null;
  closed_note: string;
  sort_order: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  values: Record<string, { value_text: string | null; is_closed: boolean }>;
}

export interface UserAccessGrant {
  id: string;
  user_id: string;
  master_table_id: string;
  record_id: string | null;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  access_scope: AccessScope;
  active: boolean;
  created_at: string;
  last_login: string | null;
  access_grants?: UserAccessGrant[];
}

export interface AuditLog {
  id: number;
  timestamp: string;
  username: string;
  role: string;
  master_table_name: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
}

export type TemplateKey = 'empty' | 'hotel_invoice' | 'contract_vendor' | 'work_plan' | 'duplicate';

export interface ColumnDraft {
  col_key: string;
  label: string;
  col_type: ColumnType;
  is_visible: boolean;
  show_in_gantt: boolean;
}
