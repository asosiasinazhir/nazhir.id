// End-to-end integration test against a running server at http://127.0.0.1:4321
// Usage: node e2e.cjs (expects local D1 migrated + admin@ani.id seeded)
const assert = require('node:assert');

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4321';

function createClient() {
  let cookieHeader = '';
  return {
    async req(path, options = {}) {
      const headers = new Headers(options.headers || {});
      if (cookieHeader) headers.set('Cookie', cookieHeader);
      if (options.json !== undefined) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(`${BASE_URL}${path}`, {
        method: options.method || (options.json !== undefined ? 'POST' : 'GET'),
        headers,
        body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
        redirect: 'manual',
      });
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      if (setCookies.length > 0) {
        const jar = new Map();
        for (const pair of cookieHeader.split(';').map((s) => s.trim()).filter(Boolean)) {
          const [k, ...rest] = pair.split('=');
          jar.set(k, rest.join('='));
        }
        for (const raw of setCookies) {
          const first = raw.split(';')[0];
          const [k, ...rest] = first.split('=');
          const val = rest.join('=');
          if (!val) jar.delete(k);
          else jar.set(k, val);
        }
        cookieHeader = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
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

async function runTest() {
  const pub = createClient();
  const nazhir = createClient();
  const admin = createClient();

  const suffix = Date.now();
  const nazhirEmail = `nazhir-e2e-${suffix}@demo.id`;
  const bwiNo = `3.3.E2E.${suffix}`;

  console.log('1. Cek halaman & API publik...');
  assert.equal((await pub.req('/')).status, 200);
  assert.equal((await pub.req('/nazhir')).status, 200);
  assert.equal((await pub.req('/api/public/nazhir')).status, 200);
  assert.equal((await pub.req(`/api/public/nazhir/check?bwi=${encodeURIComponent(bwiNo)}`)).data.found, false);

  console.log('2. Validasi registrasi & blokir Nazhir belum terverifikasi...');
  const badReg = await nazhir.req('/api/auth/register', {
    json: { email: nazhirEmail, password: '123', namaLembaga: 'Yayasan E2E', noRegBwi: bwiNo, alamat: 'Jakarta' },
  });
  assert.equal(badReg.status, 400);

  const reg = await nazhir.req('/api/auth/register', {
    json: {
      email: nazhirEmail,
      password: 'Password123!',
      namaLembaga: `Yayasan Wakaf E2E ${suffix}`,
      noRegBwi: bwiNo,
      alamat: 'Jl. Wakaf Nasional No. 1, Jakarta',
      telepon: '0215551234',
    },
  });
  assert.equal(reg.status, 200);

  const blocked = await nazhir.req('/api/aset/create', {
    json: { tipeAset: 'TANAH', namaAset: 'Blocked', nilaiEstimasi: 1000 },
  });
  assert.equal(blocked.status, 403);

  console.log('3. Login Admin & verifikasi Nazhir...');
  const loginAdmin = await admin.req('/api/auth/login', {
    json: { email: 'admin@ani.id', password: 'demo1234' },
  });
  assert.equal(loginAdmin.status, 200);

  const me = await nazhir.req('/api/auth/me');
  const nazhirId = me.data.nazhir.id;
  assert.ok(nazhirId);

  const verifyRes = await admin.req('/api/nazhir/verify', { json: { id: nazhirId, status: 'VERIFIED' } });
  assert.equal(verifyRes.status, 200);
  assert.equal((await pub.req(`/nazhir/${nazhirId}`)).status, 200);
  assert.equal((await pub.req(`/api/public/nazhir/${nazhirId}`)).status, 200);

  console.log('4. Edit profil & siklus Aset + Keuangan + Dampak...');
  assert.equal(
    (await nazhir.req('/api/nazhir/profile', {
      json: { namaLembaga: `Yayasan Wakaf Amanah ${suffix}`, alamat: 'Jl. Baru No. 2, Bandung', telepon: '022123456' },
    })).status,
    200
  );

  const asetCreate = await nazhir.req('/api/aset/create', {
    json: { tipeAset: 'TANAH', namaAset: 'Tanah Wakaf E2E', nilaiEstimasi: 150000000 },
  });
  assert.equal(asetCreate.status, 200);
  const asetId = asetCreate.data.id;

  assert.equal(
    (await nazhir.req('/api/aset/update', {
      json: { id: asetId, tipeAset: 'TANAH', namaAset: 'Tanah Wakaf E2E Revisi', nilaiEstimasi: 175000000, luasTanah: 500 },
    })).status,
    200
  );
  assert.equal((await nazhir.req('/api/aset/submit', { json: { id: asetId } })).status, 200);
  assert.equal((await admin.req('/api/aset/approve', { json: { id: asetId, status: 'APPROVED' } })).status, 200);

  const fd = new FormData();
  fd.append('file', new Blob(['%PDF-1.4\n%test\n'], { type: 'application/pdf' }), 'laporan.pdf');
  const up = await nazhir.req('/api/upload', { method: 'POST', body: fd });
  assert.equal(up.status, 200);
  assert.ok(up.data.url.startsWith('/api/files/'));

  const lap = await nazhir.req('/api/keuangan/submit', {
    json: {
      periodeBulan: 7,
      periodeTahun: 2026,
      totalPenerimaan: 20000000,
      totalPenyaluran: 5000000,
      urlDokumenPdf: up.data.url,
    },
  });
  assert.equal(lap.status, 200);
  assert.equal((await admin.req('/api/keuangan/approve', { json: { id: lap.data.id, status: 'APPROVED' } })).status, 200);

  assert.equal(
    (await nazhir.req('/api/dampak/submit', {
      json: { namaProgram: 'Beasiswa E2E', jumlahPenerima: 25, sektorDampak: 'PENDIDIKAN', deskripsiDampak: 'Beasiswa tahfidz dan sekolah.' },
    })).status,
    200
  );

  console.log('5. Siklus Akuntansi PSAK 412 penuh...');
  assert.equal((await nazhir.req('/api/akuntansi/akun/seed-coa', { json: {} })).status, 200);
  const akunList = (await nazhir.req('/api/akuntansi/akun/list')).data;
  const kas = akunList.find((a) => a.kode === '1100');
  const terima = akunList.find((a) => a.kode === '4100');

  const trx = await nazhir.req('/api/akuntansi/transaksi/create', {
    json: {
      tanggal: '2026-07-15',
      kategori: 'PENERIMAAN',
      deskripsi: 'Wakaf Uang E2E',
      baris: [
        { akunId: kas.id, debit: 10000000, kredit: 0 },
        { akunId: terima.id, debit: 0, kredit: 10000000 },
      ],
    },
  });
  assert.equal(trx.status, 200);

  const detail = await admin.req(`/api/akuntansi/transaksi/detail?id=${trx.data.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.baris.length, 2);

  assert.equal((await admin.req('/api/akuntansi/transaksi/review', { json: { id: trx.data.id, status: 'DISETUJUI' } })).status, 200);

  const psak = await nazhir.req('/api/akuntansi/laporan-psak412?tahun=2026');
  assert.equal(psak.status, 200);
  assert.equal(psak.data.posisiKeuangan.balance, 0);
  assert.equal(psak.data.posisiKeuangan.totalAset, 10000000);

  assert.equal((await nazhir.req('/api/akuntansi/tutup-buku', { json: { periodeTahun: 2026 } })).status, 200);
  const lockCheck = await nazhir.req('/api/akuntansi/lock-period');
  assert.equal(lockCheck.data[0].periode_tahun, 2026);

  console.log('SEMUA TEST SUKSES 100%');
}

runTest().catch((err) => {
  console.error('TEST GAGAL:', err);
  process.exit(1);
});
