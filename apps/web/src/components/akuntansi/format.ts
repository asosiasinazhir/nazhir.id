export interface Akun {
  id: string;
  kode: string;
  nama: string;
  tipe: 'ASET' | 'LIABILITAS' | 'ASET_NETO' | 'PENDAPATAN' | 'BEBAN';
  saldo_normal: 'DEBIT' | 'KREDIT';
  parent_id?: string | null;
  is_kas: number;
}

export const rp = (v: number | string) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(v || 0));
