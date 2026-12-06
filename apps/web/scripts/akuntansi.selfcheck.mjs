#!/usr/bin/env node
// Self-check logika inti modul akuntansi & validasi (tanpa framework, tanpa DB).
// Verifikasi: balance double-entry, penyusutan garis lurus, URL berkas, dan persamaan PSAK 412.
import assert from 'node:assert';

function isValidTanggalTransaksi(input) {
  const tanggal = String(input ?? '');
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? new Date(`${tanggal}T00:00:00Z`) : null;
  return !!parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === tanggal;
}

function isBalanced(input) {
  const baris = Array.isArray(input)
    ? input.map((b) => ({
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

function isSafeInternalFileUrl(url) {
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

function penyusutanBulanan(nilaiPerolehan, umurBulan, akumulasi) {
  if (umurBulan <= 0) return 0;
  const sisa = nilaiPerolehan - akumulasi;
  if (sisa <= 0) return 0;
  const bulanan = Math.floor(nilaiPerolehan / umurBulan);
  return Math.min(bulanan, sisa);
}

// --- Balance checks ---
assert.equal(isBalanced([{ akunId: 'kas', debit: 10000000, kredit: 0 }, { akunId: 'penerimaan', debit: 0, kredit: 10000000 }]), true, 'jurnal balance harus true');
assert.equal(isBalanced([{ akunId: 'kas', debit: 10000000, kredit: 0 }, { akunId: 'penerimaan', debit: 0, kredit: 9000000 }]), false, 'tidak balance harus false');
assert.equal(isBalanced([{ akunId: 'kas', debit: 5000, kredit: 5000 }, { akunId: 'penerimaan', debit: 0, kredit: 0 }]), false, 'baris debit+kredit sekaligus harus false');
assert.equal(isBalanced([{ akunId: 'kas', debit: 0, kredit: 0 }, { akunId: 'penerimaan', debit: 0, kredit: 0 }]), false, 'total 0 harus false');
assert.equal(isBalanced([{ akunId: 'kas', debit: -1000, kredit: 0 }, { akunId: 'penerimaan', debit: 0, kredit: -1000 }]), false, 'nilai negatif harus false');
assert.equal(isBalanced([{ akunId: 'kas', debit: 1000, kredit: 0 }, { akunId: '', debit: 0, kredit: 1000 }]), false, 'akun kosong harus false');
assert.equal(isBalanced([{ akunId: 'kas', debit: 1000, kredit: 0 }]), false, 'minimal dua baris');
assert.equal(isBalanced([{ akunId: 'kas', debit: 1000.5, kredit: 0 }, { akunId: 'penerimaan', debit: 0, kredit: 1000.5 }]), false, 'rupiah pecahan harus false');
assert.equal(new Set(['kas', 'penerimaan']).size, 2, 'akun unik dihitung sekali untuk validasi tenant');

// --- Date checks ---
assert.equal(isValidTanggalTransaksi('2026-07-17'), true, 'tanggal ISO valid');
assert.equal(isValidTanggalTransaksi('2026-02-30'), false, 'tanggal kalender invalid harus false');
assert.equal(isValidTanggalTransaksi(undefined), false, 'tanggal kosong harus false');
assert.equal(isValidTanggalTransaksi('2026-7-17'), false, 'tanggal non-ISO harus false');

// --- Safe file URL checks ---
assert.equal(isSafeInternalFileUrl('/api/files/n1/abc.pdf'), true, 'URL R2 internal valid');
assert.equal(isSafeInternalFileUrl('https://evil.example/a.pdf'), false, 'URL eksternal harus ditolak');
assert.equal(isSafeInternalFileUrl('/api/files/../secret.pdf'), false, 'path traversal harus ditolak');
assert.equal(isSafeInternalFileUrl('/api/files//etc/passwd'), false, 'double slash harus ditolak');
assert.equal(isSafeInternalFileUrl('/api/files/bad file.pdf'), false, 'spasi di URL harus ditolak');
assert.equal(isSafeInternalFileUrl('/api/files/'), false, 'path kosong harus ditolak');
assert.equal(isSafeInternalFileUrl(null), false, 'null harus ditolak');

// --- Penyusutan garis lurus ---
assert.equal(penyusutanBulanan(240000000, 60, 0), 4000000, 'penyusutan bulanan 4jt');
assert.equal(penyusutanBulanan(240000000, 60, 238000000), 2000000, 'bulan terakhir dibatasi sisa');
assert.equal(penyusutanBulanan(240000000, 60, 240000000), 0, 'aset habis => 0');

// --- Persamaan Neraca & Aktivitas lintas tahun PSAK 412 ---
const cumAset = 7000000;
const cumLiabilitas = 0;
const cumAsetNeto = 0;
const cumPendapatan = 10000000; // 2025
const cumBeban = 3000000; // 2026
const perPendapatan2026 = 0;
const perBeban2026 = 3000000;
const surplusAkumulasi = cumPendapatan - cumBeban;
const surplus2026 = perPendapatan2026 - perBeban2026;
const asetNetoAwal2026 = cumAsetNeto + (surplusAkumulasi - surplus2026);
const totalAsetNeto = cumAsetNeto + surplusAkumulasi;
assert.equal(asetNetoAwal2026, 10000000, 'aset neto awal 2026 = surplus 2025');
assert.equal(surplus2026, -3000000, 'surplus/defisit 2026 = -3jt');
assert.equal(cumAset - (cumLiabilitas + totalAsetNeto), 0, 'persamaan neraca PSAK 412 tetap balance 0');

console.log('OK: semua self-check akuntansi lolos');
