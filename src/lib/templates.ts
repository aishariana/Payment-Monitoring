import type { ColumnDraft, TemplateKey } from './types';

export interface MasterTableTemplate {
  key: Exclude<TemplateKey, 'duplicate'>;
  name: string;
  description: string;
  columns: ColumnDraft[];
}

export const HOTEL_INVOICE_COLUMNS: ColumnDraft[] = [
  {
    col_key: 'nama_hotel',
    label: 'Nama Hotel',
    col_type: 'category',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'periode_keterangan_tagihan',
    label: 'Periode / Keterangan Tagihan',
    col_type: 'text',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'tanggal_terbit_invoice',
    label: 'Tanggal Terbit Invoice',
    col_type: 'date',
    is_visible: true,
    show_in_gantt: true,
  },
  {
    col_key: 'due_date_invoice',
    label: 'Due Date Invoice',
    col_type: 'deadline_date',
    is_visible: true,
    show_in_gantt: true,
  },
  {
    col_key: 'jumlah_tagihan',
    label: 'Jumlah Tagihan',
    col_type: 'currency',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'status_pembayaran',
    label: 'Status Pembayaran',
    col_type: 'status',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'bank_pembayaran',
    label: 'Bank Pembayaran',
    col_type: 'category',
    is_visible: true,
    show_in_gantt: false,
  },
];

export const CONTRACT_VENDOR_COLUMNS: ColumnDraft[] = [
  {
    col_key: 'vendor_provider',
    label: 'Vendor / Provider',
    col_type: 'category',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'status',
    label: 'Status',
    col_type: 'status',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'target_end_of_contract',
    label: 'Target / End of Contract',
    col_type: 'deadline_date',
    is_visible: true,
    show_in_gantt: true,
  },
  {
    col_key: 'biaya',
    label: 'Biaya',
    col_type: 'currency',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'periode_siklus',
    label: 'Periode / Siklus',
    col_type: 'cycle',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'last_update',
    label: 'Last Update',
    col_type: 'date',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'jatuh_tempo_berikutnya',
    label: 'Jatuh Tempo Berikutnya',
    col_type: 'reminder_date',
    is_visible: true,
    show_in_gantt: true,
  },
];

export const WORK_PLAN_COLUMNS: ColumnDraft[] = [
  {
    col_key: 'kategori',
    label: 'Kategori',
    col_type: 'category',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'pic',
    label: 'PIC',
    col_type: 'text',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'status',
    label: 'Status',
    col_type: 'status',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'tanggal_mulai',
    label: 'Tanggal Mulai',
    col_type: 'date',
    is_visible: true,
    show_in_gantt: true,
  },
  {
    col_key: 'target_selesai',
    label: 'Target Selesai',
    col_type: 'deadline_date',
    is_visible: true,
    show_in_gantt: true,
  },
  {
    col_key: 'anggaran',
    label: 'Anggaran',
    col_type: 'currency',
    is_visible: true,
    show_in_gantt: false,
  },
  {
    col_key: 'catatan',
    label: 'Catatan',
    col_type: 'textarea',
    is_visible: true,
    show_in_gantt: false,
  },
];

// Order matters: "empty" MUST be first and default in Create Master Table modal.
export const MASTER_TABLE_TEMPLATES: MasterTableTemplate[] = [
  {
    key: 'empty',
    name: 'Template: Kosong (0 kolom)',
    description: 'Siap impor Excel atau susun kolom bebas dari awal',
    columns: [],
  },
  {
    key: 'hotel_invoice',
    name: 'Template: Tagihan & Invoice Hotel (8 kolom)',
    description: 'Skema lengkap tagihan hotel dengan Tanggal Terbit, Due Date, Nominal, Status & Bank Pembayaran',
    columns: HOTEL_INVOICE_COLUMNS,
  },
  {
    key: 'contract_vendor',
    name: 'Template: Kontrak & Vendor',
    description: 'Pemantauan kontrak vendor, siklus biaya, dan jatuh tempo berikutnya',
    columns: CONTRACT_VENDOR_COLUMNS,
  },
  {
    key: 'work_plan',
    name: 'Template: Rencana Kerja / Proyek',
    description: 'Jadwal proyek, PIC, tanggal mulai–target selesai, dan anggaran',
    columns: WORK_PLAN_COLUMNS,
  },
];

export function getTemplateColumns(key: Exclude<TemplateKey, 'duplicate'>): ColumnDraft[] {
  const found = MASTER_TABLE_TEMPLATES.find((t) => t.key === key);
  return found ? found.columns.map((c) => ({ ...c })) : [];
}
