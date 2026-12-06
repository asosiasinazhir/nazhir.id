import { z } from 'zod';

/**
 * Validasi tanggal ISO YYYY-MM-DD yang benar-benar ada di kalender UTC.
 */
export function isValidTanggalTransaksi(input: unknown): boolean {
  const tanggal = String(input ?? '');
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? new Date(`${tanggal}T00:00:00Z`) : null;
  return !!parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === tanggal;
}

/**
 * Validasi aturan double-entry: minimal 2 baris, nominal integer rupiah penuh,
 * tepat salah satu debit/kredit > 0 per baris, dan total debit == total kredit > 0.
 */
export function isBalanced(input: unknown): boolean {
  const baris = Array.isArray(input)
    ? input.map((b: any) => ({
        akunId: typeof b?.akunId === 'string' ? b.akunId.trim() : '',
        debit: Number(b?.debit ?? 0),
        kredit: Number(b?.kredit ?? 0),
      }))
    : [];
  const d = baris.reduce((s, b) => s + b.debit, 0);
  const k = baris.reduce((s, b) => s + b.kredit, 0);
  const perBarisValid = baris.every(
    (b) =>
      b.akunId.length > 0 &&
      Number.isInteger(b.debit) &&
      Number.isInteger(b.kredit) &&
      ((b.debit > 0 && b.kredit === 0) || (b.kredit > 0 && b.debit === 0))
  );
  return baris.length >= 2 && d === k && d > 0 && perBarisValid;
}

/**
 * Hitung penyusutan garis lurus bulanan, dibatasi sisa nilai buku.
 */
export function penyusutanBulanan(nilaiPerolehan: number, umurBulan: number, akumulasi: number): number {
  if (umurBulan <= 0) return 0;
  const sisa = nilaiPerolehan - akumulasi;
  if (sisa <= 0) return 0;
  const bulanan = Math.floor(nilaiPerolehan / umurBulan);
  return Math.min(bulanan, sisa);
}

/**
 * Pastikan URL berkas hanya merujuk endpoint internal /api/files/ tanpa path traversal.
 */
export function isSafeInternalFileUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  return (
    url.startsWith('/api/files/') &&
    url.length > '/api/files/'.length &&
    !url.includes('..') &&
    !url.includes('\\') &&
    !url.includes('//') &&
    !/\s/.test(url)
  );
}

const optionalTrimmedText = (maxLen: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLen, `${label} maksimal ${maxLen} karakter`)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalFileUrl = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || isSafeInternalFileUrl(v), {
    message: 'URL berkas tidak valid',
  });

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Format email tidak valid')),
  password: z
    .string()
    .min(8, 'Password minimal 8 karakter')
    .max(128, 'Password maksimal 128 karakter'),
  namaLembaga: z
    .string()
    .trim()
    .min(3, 'Nama lembaga minimal 3 karakter')
    .max(255, 'Nama lembaga maksimal 255 karakter'),
  noRegBwi: z
    .string()
    .trim()
    .min(3, 'Nomor registrasi BWI minimal 3 karakter')
    .max(100, 'Nomor registrasi BWI maksimal 100 karakter'),
  alamat: z
    .string()
    .trim()
    .min(5, 'Alamat lembaga minimal 5 karakter')
    .max(1000, 'Alamat lembaga maksimal 1000 karakter'),
  telepon: optionalTrimmedText(30, 'Nomor telepon'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Email wajib diisi'),
  password: z.string().min(1, 'Password wajib diisi'),
});

export const idSchema = z.object({
  id: z.string().trim().min(1, 'ID wajib diisi'),
});

export const createAsetSchema = z.object({
  tipeAset: z.enum(['TANAH', 'BANGUNAN', 'UANG', 'SURAT_BERHARGA'], {
    message: 'Tipe aset tidak valid',
  }),
  namaAset: z
    .string()
    .trim()
    .min(2, 'Nama aset minimal 2 karakter')
    .max(255, 'Nama aset maksimal 255 karakter'),
  nilaiEstimasi: z
    .number({ message: 'Nilai estimasi harus berupa angka' })
    .finite('Nilai estimasi tidak valid')
    .min(0, 'Nilai estimasi tidak boleh negatif'),
  luasTanah: z
    .number({ message: 'Luas tanah harus berupa angka' })
    .finite('Luas tanah tidak valid')
    .min(0, 'Luas tanah tidak boleh negatif')
    .optional()
    .nullable(),
  luasBangunan: z
    .number({ message: 'Luas bangunan harus berupa angka' })
    .finite('Luas bangunan tidak valid')
    .min(0, 'Luas bangunan tidak boleh negatif')
    .optional()
    .nullable(),
  alamatAset: optionalTrimmedText(1000, 'Alamat aset'),
  urlSertifikat: optionalFileUrl,
});

export const updateAsetSchema = createAsetSchema.extend({
  id: z.string().trim().min(1, 'ID aset wajib diisi'),
});

export const approvalSchema = z
  .object({
    id: z.string().trim().min(1, 'ID pengajuan wajib diisi'),
    status: z.enum(['APPROVED', 'REJECTED'], { message: 'Status approval tidak valid' }),
    catatanRevisi: optionalTrimmedText(1000, 'Catatan revisi'),
  })
  .refine((d) => d.status !== 'REJECTED' || Boolean(d.catatanRevisi), {
    message: 'Catatan revisi wajib diisi saat menolak pengajuan',
    path: ['catatanRevisi'],
  });

export const verifyNazhirSchema = z.object({
  id: z.string().trim().min(1, 'ID lembaga wajib diisi'),
  status: z.enum(['VERIFIED', 'REJECTED'], { message: 'Status verifikasi tidak valid' }),
});

export const submitLaporanSchema = z.object({
  periodeBulan: z
    .number({ message: 'Periode bulan harus berupa angka' })
    .int('Periode bulan harus bilangan bulat')
    .min(1, 'Periode bulan antara 1 hingga 12')
    .max(12, 'Periode bulan antara 1 hingga 12'),
  periodeTahun: z
    .number({ message: 'Periode tahun harus berupa angka' })
    .int('Periode tahun harus bilangan bulat')
    .min(2020, 'Periode tahun minimal 2020')
    .max(2100, 'Periode tahun maksimal 2100'),
  totalPenerimaan: z
    .number({ message: 'Total penerimaan harus berupa angka' })
    .finite('Total penerimaan tidak valid')
    .min(0, 'Total penerimaan tidak boleh negatif'),
  totalPenyaluran: z
    .number({ message: 'Total penyaluran harus berupa angka' })
    .finite('Total penyaluran tidak valid')
    .min(0, 'Total penyaluran tidak boleh negatif'),
  urlDokumenPdf: z
    .string()
    .trim()
    .refine(isSafeInternalFileUrl, 'URL dokumen PDF tidak valid'),
});

export const submitDampakSchema = z.object({
  namaProgram: z
    .string()
    .trim()
    .min(2, 'Nama program minimal 2 karakter')
    .max(255, 'Nama program maksimal 255 karakter'),
  jumlahPenerima: z
    .number({ message: 'Jumlah penerima harus berupa angka' })
    .int('Jumlah penerima harus bilangan bulat')
    .min(0, 'Jumlah penerima tidak boleh negatif'),
  sektorDampak: z.enum(['PENDIDIKAN', 'KESEHATAN', 'EKONOMI', 'SOSIAL'], {
    message: 'Sektor dampak tidak valid',
  }),
  deskripsiDampak: z
    .string()
    .trim()
    .min(5, 'Deskripsi dampak minimal 5 karakter')
    .max(2000, 'Deskripsi dampak maksimal 2000 karakter'),
  metrikTambahan: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const updateProfileSchema = z.object({
  namaLembaga: z
    .string()
    .trim()
    .min(3, 'Nama lembaga minimal 3 karakter')
    .max(255, 'Nama lembaga maksimal 255 karakter'),
  alamat: z
    .string()
    .trim()
    .min(5, 'Alamat lembaga minimal 5 karakter')
    .max(1000, 'Alamat lembaga maksimal 1000 karakter'),
  telepon: optionalTrimmedText(30, 'Nomor telepon'),
});

export const createAkunSchema = z.object({
  kode: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z.-]{2,20}$/, 'Kode akun harus 2-20 karakter (huruf, angka, titik, atau strip)'),
  nama: z
    .string()
    .trim()
    .min(2, 'Nama akun minimal 2 karakter')
    .max(200, 'Nama akun maksimal 200 karakter'),
  tipe: z.enum(['ASET', 'LIABILITAS', 'ASET_NETO', 'PENDAPATAN', 'BEBAN'], {
    message: 'Tipe akun tidak valid',
  }),
  saldoNormal: z.enum(['DEBIT', 'KREDIT'], { message: 'Saldo normal tidak valid' }),
  parentId: optionalTrimmedText(100, 'Parent ID'),
  isKas: z.boolean().optional().default(false),
});

export const createTransaksiSchema = z.object({
  tanggal: z.string().trim().refine(isValidTanggalTransaksi, 'Tanggal transaksi tidak valid'),
  kategori: z.enum(['PENERIMAAN', 'PENGELOLAAN', 'PENYALURAN', 'UMUM'], {
    message: 'Kategori transaksi tidak valid',
  }),
  deskripsi: z
    .string()
    .trim()
    .min(2, 'Deskripsi transaksi minimal 2 karakter')
    .max(500, 'Deskripsi transaksi maksimal 500 karakter'),
  baris: z
    .array(
      z.object({
        akunId: z.string().trim().min(1, 'Akun baris jurnal wajib dipilih'),
        debit: z.number().int('Nominal debit harus bilangan bulat').min(0),
        kredit: z.number().int('Nominal kredit harus bilangan bulat').min(0),
      })
    )
    .min(2, 'Jurnal minimal memiliki 2 baris')
    .refine((rows) => isBalanced(rows), 'Jurnal tidak balance atau baris tidak valid'),
});

export const reviewTransaksiSchema = z
  .object({
    id: z.string().trim().min(1, 'ID transaksi wajib diisi'),
    status: z.enum(['DISETUJUI', 'DITOLAK'], { message: 'Status review tidak valid' }),
    catatan: optionalTrimmedText(1000, 'Catatan review'),
  })
  .refine((d) => d.status !== 'DITOLAK' || Boolean(d.catatan), {
    message: 'Catatan review wajib diisi saat menolak transaksi',
    path: ['catatan'],
  });

export const createAsetTetapSchema = z.object({
  nama: z
    .string()
    .trim()
    .min(2, 'Nama aset tetap minimal 2 karakter')
    .max(255, 'Nama aset tetap maksimal 255 karakter'),
  kategori: z.enum(['TANAH', 'BANGUNAN', 'KENDARAAN', 'RUMAH_MAKAN', 'GREEN_HOUSE', 'LAINNYA'], {
    message: 'Kategori aset tetap tidak valid',
  }),
  nilaiPerolehan: z
    .number({ message: 'Nilai perolehan harus berupa angka' })
    .int('Nilai perolehan harus bilangan bulat')
    .min(0, 'Nilai perolehan tidak boleh negatif'),
  tanggalPerolehan: z
    .string()
    .trim()
    .refine(isValidTanggalTransaksi, 'Tanggal perolehan tidak valid'),
  umurManfaatBulan: z
    .number({ message: 'Umur manfaat harus berupa angka' })
    .int('Umur manfaat harus bilangan bulat')
    .min(0, 'Umur manfaat tidak boleh negatif')
    .max(1200, 'Umur manfaat maksimal 1200 bulan'),
  urlDokumenLegal: optionalFileUrl,
});

export const penyusutanSchema = z.object({
  periodeBulan: z
    .number({ message: 'Periode bulan harus berupa angka' })
    .int('Periode bulan harus bilangan bulat')
    .min(1, 'Periode bulan antara 1 hingga 12')
    .max(12, 'Periode bulan antara 1 hingga 12'),
  periodeTahun: z
    .number({ message: 'Periode tahun harus berupa angka' })
    .int('Periode tahun harus bilangan bulat')
    .min(2020, 'Periode tahun minimal 2020')
    .max(2100, 'Periode tahun maksimal 2100'),
});

export const tutupBukuSchema = z.object({
  periodeTahun: z
    .number({ message: 'Periode tahun harus berupa angka' })
    .int('Periode tahun harus bilangan bulat')
    .min(2020, 'Periode tahun minimal 2020')
    .max(2100, 'Periode tahun maksimal 2100'),
});
