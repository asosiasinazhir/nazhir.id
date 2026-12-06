#!/usr/bin/env node
// Verifikasi lokal Alpine-native (tanpa workerd):
// 1. Kompilasi seluruh file .astro via @astrojs/compiler
// 2. Bundling seluruh entry React/TSX via esbuild
// 3. Uji integrasi penuh terhadap real Hono `app.fetch` + SQLite (`node:sqlite`) + skema SQL D1
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import { transform as astroTransform } from '@astrojs/compiler';

const root = resolve(new URL('..', import.meta.url).pathname);

function walk(dir, ext) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

// 1. Compile all .astro files
const astroFiles = walk(join(root, 'src'), '.astro');
assert.ok(astroFiles.length >= 9, 'minimal 9 halaman/layout .astro');
for (const file of astroFiles) {
  const source = readFileSync(file, 'utf8');
  const res = await astroTransform(source, { filename: file });
  const errors = (res.diagnostics || []).filter((d) => d.severity === 1);
  assert.equal(errors.length, 0, `Astro compile error di ${file}: ${JSON.stringify(errors)}`);
}
console.log(`OK: ${astroFiles.length} file .astro berhasil dikompilasi`);

// 2. Bundle React entry islands with esbuild
const reactEntries = [
  'src/components/AuthForm.tsx',
  'src/components/ProfilLembagaCard.tsx',
  'src/components/TransactionDashboard.tsx',
  'src/components/AkuntansiDashboard.tsx',
  'src/trpc/client.ts',
];
await esbuild.build({
  entryPoints: reactEntries.map((p) => join(root, p)),
  outdir: '/tmp/nazhir-esbuild-check',
  bundle: true,
  write: false,
  format: 'esm',
  jsx: 'automatic',
  platform: 'browser',
  target: 'es2022',
});
console.log(`OK: ${reactEntries.length} React/client entry berhasil dibundle tanpa error`);

// 3. Bundle Hono API router and run live integration suite over node:sqlite
const cloudflareStubPlugin = {
  name: 'cloudflare-workers-stub',
  setup(build) {
    build.onResolve({ filter: /^cloudflare:workers$/ }, () => ({
      path: 'cloudflare:workers',
      namespace: 'cf-stub',
    }));
    build.onLoad({ filter: /.*/, namespace: 'cf-stub' }, () => ({
      contents: 'export const env = {};',
      loader: 'js',
    }));
  },
};

const apiBundleOut = '/tmp/nazhir-api-test.mjs';
await esbuild.build({
  entryPoints: [join(root, 'src/pages/api/[...path].ts')],
  outfile: apiBundleOut,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  plugins: [cloudflareStubPlugin],
});

const passwordBundleOut = '/tmp/nazhir-pw-test.mjs';
await esbuild.build({
  entryPoints: [join(root, 'src/auth/password.ts')],
  outfile: passwordBundleOut,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
});

let app;
let hashPassword;
try {
  ({ app } = await import(`${pathToFileURL(apiBundleOut).href}?t=${Date.now()}`));
  ({ hashPassword } = await import(`${pathToFileURL(passwordBundleOut).href}?t=${Date.now()}`));
} finally {
  try { unlinkSync(apiBundleOut); } catch (_) {}
  try { unlinkSync(passwordBundleOut); } catch (_) {}
}

// Build D1 shim over node:sqlite
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON;');
sqlite.exec(readFileSync(join(root, 'migrations/0001_init.sql'), 'utf8'));
sqlite.exec(readFileSync(join(root, 'migrations/0002_akuntansi_psak412.sql'), 'utf8'));

const DB = {
  prepare(query) {
    return {
      bind(...values) {
        return {
          async all() {
            const stmt = sqlite.prepare(query);
            const results = stmt.all(...values);
            return { results };
          },
        };
      },
    };
  },
};

// Build R2 bucket shim
const r2Store = new Map();
const R2_BUCKET = {
  async put(key, buffer, opts = {}) {
    r2Store.set(key, {
      bytes: new Uint8Array(buffer),
      contentType: opts?.httpMetadata?.contentType || 'application/octet-stream',
      etag: `"${crypto.randomUUID()}"`,
    });
  },
  async get(key) {
    const item = r2Store.get(key);
    if (!item) return null;
    return {
      body: item.bytes,
      httpEtag: item.etag,
      writeHttpMetadata(headers) {
        headers.set('Content-Type', item.contentType);
      },
    };
  },
};

// Seed Admin & Verifikator
sqlite
  .prepare('INSERT INTO users (id, email, hashed_password, role, nazhir_id) VALUES (?, ?, ?, ?, NULL)')
  .run(crypto.randomUUID(), 'admin@ani.id', hashPassword('demo1234'), 'ADMIN_ANI');
sqlite
  .prepare('INSERT INTO users (id, email, hashed_password, role, nazhir_id) VALUES (?, ?, ?, ?, NULL)')
  .run(crypto.randomUUID(), 'verif@ani.id', hashPassword('demo1234'), 'VERIFIKATOR');

function makeAgent() {
  const jar = new Map();
  return {
    async call(path, opts = {}) {
      const headers = new Headers(opts.headers || {});
      if (jar.size > 0) {
        headers.set('Cookie', [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '));
      }
      if (opts.json !== undefined) headers.set('Content-Type', 'application/json');
      const req = new Request(`https://nazhir.id${path}`, {
        method: opts.method || (opts.json !== undefined ? 'POST' : 'GET'),
        headers,
        body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
      });
      const res = await app.fetch(req, { DB, R2_BUCKET });
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const raw of setCookies) {
        const first = raw.split(';')[0];
        const eq = first.indexOf('=');
        const k = first.slice(0, eq);
        const v = first.slice(eq + 1);
        if (!v) jar.delete(k);
        else jar.set(k, v);
      }
      const text = await res.text();
      let data = text;
      try {
        data = JSON.parse(text);
      } catch (_) {}
      return { status: res.status, data, headers: res.headers };
    },
  };
}

const pub = makeAgent();
const nazhirA = makeAgent();
const nazhirB = makeAgent();
const admin = makeAgent();
const verif = makeAgent();

// Public empty state
assert.equal((await pub.call('/api/public/nazhir')).status, 200);
assert.equal((await pub.call('/api/public/nazhir')).data.length, 0);
assert.equal((await pub.call('/api/public/nazhir/check')).status, 400);
assert.equal((await pub.call('/api/public/nazhir/check?bwi=3.3.99999')).data.found, false);

// Auth validation & register
assert.equal(
  (await nazhirA.call('/api/auth/register', {
    json: { email: 'bad', password: '123', namaLembaga: 'Ya', noRegBwi: '1', alamat: 'Jl' },
  })).status,
  400
);

assert.equal(
  (await nazhirA.call('/api/auth/register', {
    json: {
      email: 'YayasanA@Demo.ID',
      password: 'Password123!',
      namaLembaga: 'Yayasan Wakaf Amanah',
      noRegBwi: '3.3.00001',
      alamat: 'Jl. Wakaf No. 10, Jakarta',
      telepon: '0215550001',
    },
  })).status,
  200
);

assert.equal(
  (await nazhirB.call('/api/auth/register', {
    json: {
      email: 'yayasanb@demo.id',
      password: 'Password123!',
      namaLembaga: 'Yayasan Wakaf Berkah',
      noRegBwi: '3.3.00002',
      alamat: 'Jl. Berkah No. 2, Surabaya',
    },
  })).status,
  200
);

// Unverified nazhir blocked + public profile hidden (404)
assert.equal((await nazhirA.call('/api/aset/create', { json: { tipeAset: 'TANAH', namaAset: 'X', nilaiEstimasi: 100 } })).status, 403);
assert.equal((await nazhirA.call('/api/akuntansi/akun/seed-coa', { json: {} })).status, 403);

const meA = await nazhirA.call('/api/auth/me');
assert.equal(meA.data.user.email, 'yayasana@demo.id');
const nazhirAId = meA.data.nazhir.id;

assert.equal((await pub.call(`/api/public/nazhir/${nazhirAId}`)).status, 404);
const bwiPending = await pub.call('/api/public/nazhir/check?bwi=3.3.00001');
assert.equal(bwiPending.data.found, true);
assert.equal(bwiPending.data.nazhir.id, null);
assert.equal(bwiPending.data.nazhir.status_verifikasi, 'PENDING');

// Logout & case-insensitive login
assert.equal((await nazhirA.call('/api/auth/logout', { json: {} })).status, 200);
assert.equal((await nazhirA.call('/api/auth/me')).data.user, null);
assert.equal((await nazhirA.call('/api/auth/login', { json: { email: 'YAYASANA@demo.id', password: 'Password123!' } })).status, 200);

// Admin & Verifikator login + verification
assert.equal((await admin.call('/api/auth/login', { json: { email: 'admin@ani.id', password: 'demo1234' } })).status, 200);
assert.equal((await verif.call('/api/auth/login', { json: { email: 'verif@ani.id', password: 'demo1234' } })).status, 200);

assert.equal((await verif.call('/api/nazhir/verify', { json: { id: nazhirAId, status: 'VERIFIED' } })).status, 200);
const bwiVerified = await pub.call('/api/public/nazhir/check?bwi=3.3.00001');
assert.equal(bwiVerified.data.nazhir.id, nazhirAId);
assert.equal(bwiVerified.data.nazhir.status_verifikasi, 'VERIFIED');

// Update profile
assert.equal(
  (await nazhirA.call('/api/nazhir/profile', {
    json: { namaLembaga: 'Yayasan Wakaf Amanah Nusantara', alamat: 'Jl. Merdeka No. 88, Bandung', telepon: '022888999' },
  })).status,
  200
);

// Upload R2 validation & tenant isolation
const badFd = new FormData();
badFd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'bad.txt');
assert.equal((await nazhirA.call('/api/upload', { method: 'POST', body: badFd })).status, 415);

const bigFd = new FormData();
bigFd.append('file', new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' }), 'big.pdf');
assert.equal((await nazhirA.call('/api/upload', { method: 'POST', body: bigFd })).status, 413);

const certFd = new FormData();
certFd.append('file', new Blob(['%PDF-1.4\n%cert\n'], { type: 'application/pdf' }), 'sertifikat.pdf');
const certUp = await nazhirA.call('/api/upload', { method: 'POST', body: certFd });
assert.equal(certUp.status, 200);
const certUrl = certUp.data.url;
assert.equal((await nazhirA.call(certUrl)).status, 200);
assert.equal((await verif.call(certUrl)).status, 200);
assert.equal((await nazhirB.call(certUrl)).status, 403);

// Aset lifecycle (create -> edit -> submit -> reject w/o reason 400 -> reject w/ reason -> edit -> submit -> approve)
const asetCreate = await nazhirA.call('/api/aset/create', {
  json: { tipeAset: 'TANAH', namaAset: 'Tanah Wakaf Awal', nilaiEstimasi: 500000000, luasTanah: 1200, alamatAset: 'Bandung', urlSertifikat: certUrl },
});
assert.equal(asetCreate.status, 200);
const asetId = asetCreate.data.id;

assert.equal(
  (await nazhirA.call('/api/aset/update', {
    json: { id: asetId, tipeAset: 'TANAH', namaAset: 'Tanah Wakaf Produktif', nilaiEstimasi: 600000000, luasTanah: 1500, alamatAset: 'Kab. Bandung' },
  })).status,
  200
);
assert.equal((await nazhirA.call('/api/aset/submit', { json: { id: asetId } })).status, 200);
assert.equal((await verif.call('/api/aset/approve', { json: { id: asetId, status: 'REJECTED' } })).status, 400);
assert.equal((await verif.call('/api/aset/approve', { json: { id: asetId, status: 'REJECTED', catatanRevisi: 'Lengkapi batas tanah' } })).status, 200);
assert.equal(
  (await nazhirA.call('/api/aset/update', {
    json: { id: asetId, tipeAset: 'TANAH', namaAset: 'Tanah Wakaf Produktif (Lengkap)', nilaiEstimasi: 600000000, luasTanah: 1500, alamatAset: 'Kab. Bandung Selatan' },
  })).status,
  200
);
assert.equal((await nazhirA.call('/api/aset/submit', { json: { id: asetId } })).status, 200);
assert.equal((await verif.call('/api/aset/approve', { json: { id: asetId, status: 'APPROVED' } })).status, 200);

// Keuangan lifecycle (submit -> duplicate 409 -> reject -> resubmit -> approve)
const lap1 = await nazhirA.call('/api/keuangan/submit', {
  json: { periodeBulan: 6, periodeTahun: 2026, totalPenerimaan: 50000000, totalPenyaluran: 15000000, urlDokumenPdf: certUrl },
});
assert.equal(lap1.status, 200);
assert.equal(
  (await nazhirA.call('/api/keuangan/submit', {
    json: { periodeBulan: 6, periodeTahun: 2026, totalPenerimaan: 50000000, totalPenyaluran: 15000000, urlDokumenPdf: certUrl },
  })).status,
  409
);
assert.equal((await verif.call('/api/keuangan/approve', { json: { id: lap1.data.id, status: 'REJECTED', catatanRevisi: 'Nominal selisih' } })).status, 200);
assert.equal(
  (await nazhirA.call('/api/keuangan/submit', {
    json: { periodeBulan: 6, periodeTahun: 2026, totalPenerimaan: 55000000, totalPenyaluran: 15000000, urlDokumenPdf: certUrl },
  })).status,
  200
);
assert.equal((await verif.call('/api/keuangan/approve', { json: { id: lap1.data.id, status: 'APPROVED' } })).status, 200);

// Dampak + Public transparency payload (verify NO url_sertifikat & NO emails)
assert.equal(
  (await nazhirA.call('/api/dampak/submit', {
    json: { namaProgram: 'Klinik Wakaf', jumlahPenerima: 120, sektorDampak: 'KESEHATAN', deskripsiDampak: 'Layanan kesehatan gratis dhuafa.' },
  })).status,
  200
);

const pubProfile = await pub.call(`/api/public/nazhir/${nazhirAId}`);
assert.equal(pubProfile.status, 200);
assert.equal(pubProfile.data.summary.totalAset, 1);
assert.equal(pubProfile.data.summary.nilaiAset, 600000000);
assert.equal(pubProfile.data.summary.totalPenerimaan, 55000000);
assert.equal(pubProfile.data.summary.totalPenerimaManfaat, 120);
assert.equal('url_sertifikat' in pubProfile.data.asetApproved[0], false);
assert.equal(JSON.stringify(pubProfile.data).includes('yayasana@demo.id'), false);

// Akuntansi PSAK 412 lifecycle
const seedRes = await nazhirA.call('/api/akuntansi/akun/seed-coa', { json: {} });
assert.equal(seedRes.status, 200);
assert.equal(seedRes.data.count, 17);

const akunList = (await nazhirA.call('/api/akuntansi/akun/list')).data;
const akunAsetInduk = akunList.find((a) => a.kode === '1000');
const akunKas = akunList.find((a) => a.kode === '1100');
const akunWakafUang = akunList.find((a) => a.kode === '4100');
const akunSalur = akunList.find((a) => a.kode === '5100');

assert.equal(
  (await nazhirA.call('/api/akuntansi/akun/create', {
    json: { kode: '1110', nama: 'Bank Syariah Wakaf', tipe: 'ASET', saldoNormal: 'DEBIT', parentId: akunAsetInduk.id, isKas: true },
  })).status,
  200
);
assert.equal(
  (await nazhirA.call('/api/akuntansi/akun/create', {
    json: { kode: '1120', nama: 'Invalid Parent', tipe: 'ASET', saldoNormal: 'DEBIT', parentId: 'nonexistent-parent' },
  })).status,
  400
);

// Reject invalid date & unbalanced journal
assert.equal(
  (await nazhirA.call('/api/akuntansi/transaksi/create', {
    json: {
      tanggal: '2026-02-30',
      kategori: 'PENERIMAAN',
      deskripsi: 'Tanggal Invalid',
      baris: [
        { akunId: akunKas.id, debit: 1000, kredit: 0 },
        { akunId: akunWakafUang.id, debit: 0, kredit: 1000 },
      ],
    },
  })).status,
  400
);
assert.equal(
  (await nazhirA.call('/api/akuntansi/transaksi/create', {
    json: {
      tanggal: '2026-07-01',
      kategori: 'PENERIMAAN',
      deskripsi: 'Tidak Balance',
      baris: [
        { akunId: akunKas.id, debit: 1000, kredit: 0 },
        { akunId: akunWakafUang.id, debit: 0, kredit: 500 },
      ],
    },
  })).status,
  400
);

// 2025 receipt (10jt) + 2026 distribution (3jt) + rejected tx
const tx2025 = await nazhirA.call('/api/akuntansi/transaksi/create', {
  json: {
    tanggal: '2025-12-20',
    kategori: 'PENERIMAAN',
    deskripsi: 'Wakaf Uang Akhir Tahun 2025',
    baris: [
      { akunId: akunKas.id, debit: 10000000, kredit: 0 },
      { akunId: akunWakafUang.id, debit: 0, kredit: 10000000 },
    ],
  },
});
assert.equal(tx2025.status, 200);

const tx2026 = await nazhirA.call('/api/akuntansi/transaksi/create', {
  json: {
    tanggal: '2026-03-10',
    kategori: 'PENYALURAN',
    deskripsi: 'Penyaluran Beasiswa 2026',
    baris: [
      { akunId: akunSalur.id, debit: 3000000, kredit: 0 },
      { akunId: akunKas.id, debit: 0, kredit: 3000000 },
    ],
  },
});
assert.equal(tx2026.status, 200);

const txBad = await nazhirA.call('/api/akuntansi/transaksi/create', {
  json: {
    tanggal: '2026-04-01',
    kategori: 'UMUM',
    deskripsi: 'Jurnal Koreksi Salah',
    baris: [
      { akunId: akunSalur.id, debit: 100000, kredit: 0 },
      { akunId: akunKas.id, debit: 0, kredit: 100000 },
    ],
  },
});
assert.equal(txBad.status, 200);

// Admin/Verifikator queue inspection & review
const pendingQueue = await admin.call('/api/akuntansi/transaksi/list?status=DIAJUKAN');
assert.equal(pendingQueue.status, 200);
assert.equal(pendingQueue.data.length, 3);

const txDetail = await admin.call(`/api/akuntansi/transaksi/detail?id=${tx2025.data.id}`);
assert.equal(txDetail.status, 200);
assert.equal(txDetail.data.baris.length, 2);

assert.equal((await admin.call('/api/akuntansi/transaksi/review', { json: { id: txBad.data.id, status: 'DITOLAK' } })).status, 400);
assert.equal((await admin.call('/api/akuntansi/transaksi/review', { json: { id: txBad.data.id, status: 'DITOLAK', catatan: 'Salah akun' } })).status, 200);
assert.equal((await admin.call('/api/akuntansi/transaksi/review', { json: { id: tx2025.data.id, status: 'DISETUJUI' } })).status, 200);
assert.equal((await verif.call('/api/akuntansi/transaksi/review', { json: { id: tx2026.data.id, status: 'DISETUJUI' } })).status, 200);

// Buku Besar & Neraca Saldo
const ledgerKas = await nazhirA.call(`/api/akuntansi/buku-besar?akunId=${akunKas.id}`);
assert.equal(ledgerKas.status, 200);
assert.equal(ledgerKas.data.length, 2);
assert.equal(ledgerKas.data[0].tanggal, '2025-12-20');
assert.equal((await nazhirA.call('/api/akuntansi/buku-besar?akunId=invalid')).status, 404);

const neraca = await nazhirA.call('/api/akuntansi/neraca-saldo');
assert.equal(neraca.status, 200);
const sumD = neraca.data.reduce((s, r) => s + Number(r.total_debit), 0);
const sumK = neraca.data.reduce((s, r) => s + Number(r.total_kredit), 0);
assert.equal(sumD, 13000000);
assert.equal(sumK, 13000000);

// Laporan PSAK 412 all-time and ?tahun=2026
const psakAll = await nazhirA.call('/api/akuntansi/laporan-psak412');
assert.equal(psakAll.status, 200);
assert.equal(psakAll.data.posisiKeuangan.totalAset, 7000000);
assert.equal(psakAll.data.posisiKeuangan.balance, 0);
assert.equal(psakAll.data.aktivitas.surplusDefisit, 7000000);

const psak2026 = await nazhirA.call('/api/akuntansi/laporan-psak412?tahun=2026');
assert.equal(psak2026.status, 200);
assert.equal(psak2026.data.posisiKeuangan.totalAset, 7000000);
assert.equal(psak2026.data.posisiKeuangan.asetNetoAwal, 10000000);
assert.equal(psak2026.data.aktivitas.totalPenerimaan, 0);
assert.equal(psak2026.data.aktivitas.totalPenyaluranBeban, 3000000);
assert.equal(psak2026.data.aktivitas.surplusDefisit, -3000000);
assert.equal(psak2026.data.posisiKeuangan.balance, 0);

// Aset Tetap + Penyusutan idempotent + Tutup Buku + Audit Trail
const asetTetapRes = await nazhirA.call('/api/akuntansi/aset-tetap/create', {
  json: {
    nama: 'Ambulans Wakaf',
    kategori: 'KENDARAAN',
    nilaiPerolehan: 240000000,
    tanggalPerolehan: '2026-01-01',
    umurManfaatBulan: 60,
    urlDokumenLegal: certUrl,
  },
});
assert.equal(asetTetapRes.status, 200);

const susut1 = await nazhirA.call('/api/akuntansi/aset-tetap/penyusutan', { json: { periodeBulan: 7, periodeTahun: 2026 } });
assert.equal(susut1.status, 200);
assert.equal(susut1.data.diproses, 1);

const susut2 = await nazhirA.call('/api/akuntansi/aset-tetap/penyusutan', { json: { periodeBulan: 7, periodeTahun: 2026 } });
assert.equal(susut2.status, 200);
assert.equal(susut2.data.diproses, 0);

const susutLogs = await nazhirA.call('/api/akuntansi/aset-tetap/penyusutan-log');
assert.equal(susutLogs.status, 200);
assert.equal(susutLogs.data[0].nilai_penyusutan, 4000000);

assert.equal((await nazhirA.call('/api/akuntansi/tutup-buku', { json: { periodeTahun: 2026 } })).status, 200);
const locks = await nazhirA.call('/api/akuntansi/lock-period');
assert.equal(locks.status, 200);
assert.equal(locks.data[0].periode_tahun, 2026);

assert.equal(
  (await nazhirA.call('/api/akuntansi/transaksi/create', {
    json: {
      tanggal: '2026-08-01',
      kategori: 'UMUM',
      deskripsi: 'Terkunci',
      baris: [
        { akunId: akunSalur.id, debit: 1000, kredit: 0 },
        { akunId: akunKas.id, debit: 0, kredit: 1000 },
      ],
    },
  })).status,
  409
);
assert.equal((await nazhirA.call('/api/akuntansi/aset-tetap/penyusutan', { json: { periodeBulan: 8, periodeTahun: 2026 } })).status, 409);

const audit = await nazhirA.call('/api/akuntansi/audit-trail');
assert.equal(audit.status, 200);
assert.ok(audit.data.length >= 6);

console.log('OK: seluruh integrasi API Hono + SQLite + R2 PSAK 412 lolos 100%');
