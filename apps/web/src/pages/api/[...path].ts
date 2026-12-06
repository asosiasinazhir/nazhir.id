import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import type { ZodType } from 'zod';
import { getDB } from '../../db';
import { getLucia } from '../../auth';
import { hashPassword, verifyPassword } from '../../auth/password';
import {
  approvalSchema,
  createAkunSchema,
  createAsetSchema,
  createAsetTetapSchema,
  createTransaksiSchema,
  idSchema,
  loginSchema,
  penyusutanBulanan,
  penyusutanSchema,
  registerSchema,
  reviewTransaksiSchema,
  submitDampakSchema,
  submitLaporanSchema,
  tutupBukuSchema,
  updateAsetSchema,
  updateProfileSchema,
  verifyNazhirSchema,
} from '../../lib/validation';

const app = new Hono<{
  Bindings: {
    DB: any;
    R2_BUCKET: any;
  };
  Variables: {
    sql: ReturnType<typeof getDB>;
    lucia: ReturnType<typeof getLucia>;
    user: any;
    session: any;
  };
}>({ strict: false });

const getBucket = (c: any) => (c.env as any)?.R2_BUCKET ?? (env as any)?.R2_BUCKET;

// Middleware Setup DB & Auth
app.use('*', async (c, next) => {
  const bindings = c.env && (c.env as any).DB ? c.env : (env as any);
  const sql = getDB(bindings as any);
  const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
  const lucia = getLucia(sql, isProd);

  c.set('sql', sql);
  c.set('lucia', lucia);

  // Authenticate session from Cookie
  const cookieHeader = c.req.header('cookie') || '';
  const sessionId = cookieHeader
    .split(';')
    .map((v) => v.trim().split(/=(.*)/s))
    .find((v) => v[0] === lucia.sessionCookieName)?.[1];

  if (sessionId) {
    try {
      const { user, session } = await lucia.validateSession(sessionId);
      if (session) {
        c.set('user', user);
        c.set('session', session);
      }
    } catch (_) {}
  }
  await next();
});

// Guard & Validation Helpers
class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const getAuth = (c: any) => {
  const user = c.get('user');
  const session = c.get('session');
  if (!user || !session) {
    throw new HttpError(401, 'Silakan login terlebih dahulu');
  }
  return { user, session };
};

async function parseJsonBody<T>(c: any, schema: ZodType<T>): Promise<T> {
  const raw = await c.req.json().catch(() => null);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpError(400, 'Payload JSON tidak valid');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues[0]?.message || 'Input tidak valid');
  }
  return parsed.data;
}

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.message }, err.status as any);
  }
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

// Guard: verified nazhir
const assertVerifiedNazhir = async (sql: any, user: any) => {
  if (user.role !== 'NAZHIR' || !user.nazhirId) {
    throw new HttpError(403, 'Hanya akun Nazhir yang dapat melakukan aksi ini');
  }
  const [nazhir] = await sql`SELECT status_verifikasi FROM nazhir WHERE id = ${user.nazhirId} LIMIT 1`;
  if (!nazhir || nazhir.status_verifikasi !== 'VERIFIED') {
    throw new HttpError(403, 'Akun lembaga Anda belum diverifikasi Admin ANI');
  }
};

const isReviewer = (role: string) => role === 'ADMIN_ANI' || role === 'VERIFIKATOR';

// Auth routes
app.post('/api/auth/register', async (c) => {
  const data = await parseJsonBody(c, registerSchema);
  const sql = c.get('sql');
  const lucia = c.get('lucia');

  const existingUser = await sql`SELECT id FROM users WHERE LOWER(email) = LOWER(${data.email}) LIMIT 1`;
  if (existingUser.length > 0) {
    return c.json({ error: 'Email sudah terdaftar' }, 409);
  }
  const existingBwi = await sql`SELECT id FROM nazhir WHERE LOWER(no_reg_bwi) = LOWER(${data.noRegBwi}) LIMIT 1`;
  if (existingBwi.length > 0) {
    return c.json({ error: 'Nomor registrasi BWI sudah terdaftar' }, 409);
  }

  const nazhirId = crypto.randomUUID();
  const userId = crypto.randomUUID();

  await sql`
    INSERT INTO nazhir (id, nama_lembaga, no_reg_bwi, alamat, telepon)
    VALUES (${nazhirId}, ${data.namaLembaga}, ${data.noRegBwi}, ${data.alamat}, ${data.telepon})
  `;
  const hashedPassword = hashPassword(data.password);
  await sql`
    INSERT INTO users (id, email, hashed_password, role, nazhir_id)
    VALUES (${userId}, ${data.email}, ${hashedPassword}, 'NAZHIR', ${nazhirId})
  `;

  const session = await lucia.createSession(userId, {});
  const sessionCookie = lucia.createSessionCookie(session.id);
  c.header('Set-Cookie', sessionCookie.serialize(), { append: true });
  return c.json({ success: true });
});

app.post('/api/auth/login', async (c) => {
  const data = await parseJsonBody(c, loginSchema);
  const sql = c.get('sql');
  const lucia = c.get('lucia');

  const [user] = await sql`SELECT id, email, hashed_password, role, nazhir_id FROM users WHERE LOWER(email) = LOWER(${data.email}) LIMIT 1`;
  if (!user || !verifyPassword(data.password, user.hashed_password)) {
    return c.json({ error: 'Email atau password salah' }, 401);
  }

  const session = await lucia.createSession(user.id, {});
  const sessionCookie = lucia.createSessionCookie(session.id);
  c.header('Set-Cookie', sessionCookie.serialize(), { append: true });
  return c.json({ success: true });
});

app.post('/api/auth/logout', async (c) => {
  const { session } = getAuth(c);
  const lucia = c.get('lucia');
  await lucia.invalidateSession(session.id);
  const blankCookie = lucia.createBlankSessionCookie();
  c.header('Set-Cookie', blankCookie.serialize(), { append: true });
  return c.json({ success: true });
});

app.get('/api/auth/me', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ user: null });
  const sql = c.get('sql');
  let nazhir = null;
  if (user.nazhirId) {
    const [n] = await sql`SELECT id, nama_lembaga, no_reg_bwi, alamat, telepon, status_verifikasi, created_at FROM nazhir WHERE id = ${user.nazhirId} LIMIT 1`;
    nazhir = n || null;
  }
  return c.json({
    user: { id: user.id, email: user.email, role: user.role },
    nazhir,
  });
});

// Public directory & transparency routes (no auth required)
app.get('/api/public/nazhir', async (c) => {
  const sql = c.get('sql');
  const q = (c.req.query('q') || '').trim();
  const limitRaw = Number(c.req.query('limit') || 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 50;

  let rows: any[];
  if (q) {
    const like = `%${q}%`;
    rows = await sql`
      SELECT n.id, n.nama_lembaga, n.no_reg_bwi, n.alamat, n.telepon, n.status_verifikasi, n.created_at,
        COALESCE((SELECT COUNT(*) FROM aset_wakaf a WHERE a.nazhir_id = n.id AND a.status_approval = 'APPROVED'), 0) AS total_aset_approved,
        COALESCE((SELECT SUM(nilai_estimasi) FROM aset_wakaf a WHERE a.nazhir_id = n.id AND a.status_approval = 'APPROVED'), 0) AS nilai_aset_approved,
        COALESCE((SELECT SUM(jumlah_penerima) FROM laporan_dampak_sosial d WHERE d.nazhir_id = n.id), 0) AS total_penerima_manfaat
      FROM nazhir n
      WHERE n.status_verifikasi = 'VERIFIED'
        AND (LOWER(n.nama_lembaga) LIKE LOWER(${like}) OR LOWER(n.no_reg_bwi) LIKE LOWER(${like}) OR LOWER(n.alamat) LIKE LOWER(${like}))
      ORDER BY n.nama_lembaga ASC
      LIMIT ${limit}
    `;
  } else {
    rows = await sql`
      SELECT n.id, n.nama_lembaga, n.no_reg_bwi, n.alamat, n.telepon, n.status_verifikasi, n.created_at,
        COALESCE((SELECT COUNT(*) FROM aset_wakaf a WHERE a.nazhir_id = n.id AND a.status_approval = 'APPROVED'), 0) AS total_aset_approved,
        COALESCE((SELECT SUM(nilai_estimasi) FROM aset_wakaf a WHERE a.nazhir_id = n.id AND a.status_approval = 'APPROVED'), 0) AS nilai_aset_approved,
        COALESCE((SELECT SUM(jumlah_penerima) FROM laporan_dampak_sosial d WHERE d.nazhir_id = n.id), 0) AS total_penerima_manfaat
      FROM nazhir n
      WHERE n.status_verifikasi = 'VERIFIED'
      ORDER BY n.nama_lembaga ASC
      LIMIT ${limit}
    `;
  }

  return c.json(
    rows.map((r) => ({
      ...r,
      total_aset_approved: Number(r.total_aset_approved ?? 0),
      nilai_aset_approved: Number(r.nilai_aset_approved ?? 0),
      total_penerima_manfaat: Number(r.total_penerima_manfaat ?? 0),
    }))
  );
});

app.get('/api/public/nazhir/check', async (c) => {
  const bwi = (c.req.query('bwi') || '').trim();
  if (!bwi) {
    return c.json({ error: 'Nomor registrasi BWI wajib diisi' }, 400);
  }
  const sql = c.get('sql');
  const [row] = await sql`
    SELECT id, nama_lembaga, no_reg_bwi, status_verifikasi
    FROM nazhir
    WHERE LOWER(no_reg_bwi) = LOWER(${bwi})
    LIMIT 1
  `;
  if (!row) {
    return c.json({ found: false, nazhir: null });
  }
  return c.json({
    found: true,
    nazhir: {
      id: row.status_verifikasi === 'VERIFIED' ? row.id : null,
      nama_lembaga: row.nama_lembaga,
      no_reg_bwi: row.no_reg_bwi,
      status_verifikasi: row.status_verifikasi,
    },
  });
});

app.get('/api/public/nazhir/:id', async (c) => {
  const id = (c.req.param('id') || '').trim();
  const sql = c.get('sql');
  const [profile] = await sql`
    SELECT id, nama_lembaga, no_reg_bwi, alamat, telepon, status_verifikasi, created_at
    FROM nazhir
    WHERE id = ${id} AND status_verifikasi = 'VERIFIED'
    LIMIT 1
  `;
  if (!profile) {
    return c.json({ error: 'Lembaga Nazhir terverifikasi tidak ditemukan' }, 404);
  }

  const asetApproved = await sql`
    SELECT id, tipe_aset, nama_aset, nilai_estimasi, luas_tanah, luas_bangunan, alamat_aset, created_at
    FROM aset_wakaf
    WHERE nazhir_id = ${id} AND status_approval = 'APPROVED'
    ORDER BY created_at DESC
  `;
  const [keuanganStats] = await sql`
    SELECT COALESCE(SUM(total_penerimaan), 0) AS total_penerimaan, COALESCE(SUM(total_penyaluran), 0) AS total_penyaluran
    FROM laporan_keuangan
    WHERE nazhir_id = ${id} AND status_approval = 'APPROVED'
  `;
  const dampakList = await sql`
    SELECT id, nama_program, jumlah_penerima, sektor_dampak, deskripsi_dampak, created_at
    FROM laporan_dampak_sosial
    WHERE nazhir_id = ${id}
    ORDER BY created_at DESC
  `;

  const nilaiAset = asetApproved.reduce((s: number, a: any) => s + Number(a.nilai_estimasi ?? 0), 0);
  const totalPenerimaManfaat = dampakList.reduce((s: number, d: any) => s + Number(d.jumlah_penerima ?? 0), 0);

  return c.json({
    profile,
    summary: {
      totalAset: asetApproved.length,
      nilaiAset,
      totalPenerimaan: Number(keuanganStats?.total_penerimaan ?? 0),
      totalPenyaluran: Number(keuanganStats?.total_penyaluran ?? 0),
      totalPenerimaManfaat,
    },
    asetApproved,
    dampakList,
  });
});

// Aset routes
app.post('/api/aset/create', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, createAsetSchema);
  const id = crypto.randomUUID();
  await sql`INSERT INTO aset_wakaf (id, nazhir_id, tipe_aset, nama_aset, nilai_estimasi, luas_tanah, luas_bangunan, alamat_aset, url_sertifikat)
    VALUES (${id}, ${user.nazhirId}, ${data.tipeAset}, ${data.namaAset}, ${data.nilaiEstimasi}, ${data.luasTanah ?? null}, ${data.luasBangunan ?? null}, ${data.alamatAset}, ${data.urlSertifikat})`;
  return c.json({ success: true, id });
});

app.post('/api/aset/update', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, updateAsetSchema);
  const [aset] = await sql`
    UPDATE aset_wakaf
    SET tipe_aset = ${data.tipeAset}, nama_aset = ${data.namaAset}, nilai_estimasi = ${data.nilaiEstimasi}, luas_tanah = ${data.luasTanah ?? null}, luas_bangunan = ${data.luasBangunan ?? null}, alamat_aset = ${data.alamatAset}, url_sertifikat = COALESCE(${data.urlSertifikat}, url_sertifikat), status_approval = 'DRAFT', catatan_revisi = null
    WHERE id = ${data.id} AND nazhir_id = ${user.nazhirId} AND status_approval IN ('DRAFT', 'REJECTED')
    RETURNING id
  `;
  if (!aset) return c.json({ error: 'Aset tidak bisa diedit' }, 403);
  return c.json({ success: true, id: aset.id });
});

app.post('/api/aset/submit', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, idSchema);
  const [aset] = await sql`
    UPDATE aset_wakaf SET status_approval = 'SUBMITTED', catatan_revisi = null
    WHERE id = ${data.id} AND nazhir_id = ${user.nazhirId} AND status_approval IN ('DRAFT', 'REJECTED')
    RETURNING id
  `;
  if (!aset) return c.json({ error: 'Aset tidak bisa diajukan' }, 403);
  return c.json({ success: true });
});

app.get('/api/aset/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (user.role === 'NAZHIR') {
    const list = await sql`SELECT id, tipe_aset, nama_aset, nilai_estimasi, luas_tanah, luas_bangunan, alamat_aset, status_approval, catatan_revisi, url_sertifikat, created_at FROM aset_wakaf WHERE nazhir_id = ${user.nazhirId} ORDER BY created_at DESC`;
    return c.json(list);
  }
  const list = await sql`SELECT a.id, a.tipe_aset, a.nama_aset, a.nilai_estimasi, a.luas_tanah, a.luas_bangunan, a.alamat_aset, a.status_approval, a.catatan_revisi, a.url_sertifikat, a.created_at, n.nama_lembaga FROM aset_wakaf a JOIN nazhir n ON a.nazhir_id = n.id ORDER BY a.created_at DESC`;
  return c.json(list);
});

app.post('/api/aset/approve', async (c) => {
  const { user } = getAuth(c);
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const sql = c.get('sql');
  const data = await parseJsonBody(c, approvalSchema);
  const [aset] = await sql`UPDATE aset_wakaf SET status_approval = ${data.status}, catatan_revisi = ${data.catatanRevisi} WHERE id = ${data.id} AND status_approval = 'SUBMITTED' RETURNING id`;
  if (!aset) return c.json({ error: 'Aset tidak bisa direview' }, 400);
  return c.json({ success: true });
});

// Keuangan routes
app.post('/api/keuangan/submit', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, submitLaporanSchema);

  const existing = await sql`SELECT id FROM laporan_keuangan WHERE nazhir_id = ${user.nazhirId} AND periode_bulan = ${data.periodeBulan} AND periode_tahun = ${data.periodeTahun} LIMIT 1`;
  if (existing.length > 0) {
    const [laporan] = await sql`
      UPDATE laporan_keuangan
      SET total_penerimaan = ${data.totalPenerimaan}, total_penyaluran = ${data.totalPenyaluran}, url_dokumen_pdf = ${data.urlDokumenPdf}, status_approval = 'SUBMITTED', catatan_revisi = null
      WHERE nazhir_id = ${user.nazhirId} AND periode_bulan = ${data.periodeBulan} AND periode_tahun = ${data.periodeTahun} AND status_approval = 'REJECTED'
      RETURNING id
    `;
    if (laporan) return c.json({ success: true, id: laporan.id });
    return c.json({ error: 'Laporan keuangan untuk periode ini sudah pernah dikirim.' }, 409);
  }

  const [laporan] = await sql`
    INSERT INTO laporan_keuangan (id, nazhir_id, periode_bulan, periode_tahun, total_penerimaan, total_penyaluran, url_dokumen_pdf)
    VALUES (${crypto.randomUUID()}, ${user.nazhirId}, ${data.periodeBulan}, ${data.periodeTahun}, ${data.totalPenerimaan}, ${data.totalPenyaluran}, ${data.urlDokumenPdf})
    RETURNING id
  `;
  return c.json({ success: true, id: laporan.id });
});

app.get('/api/keuangan/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (user.role === 'NAZHIR') {
    const list = await sql`SELECT id, periode_bulan, periode_tahun, total_penerimaan, total_penyaluran, url_dokumen_pdf, status_approval, catatan_revisi, created_at FROM laporan_keuangan WHERE nazhir_id = ${user.nazhirId} ORDER BY periode_tahun DESC, periode_bulan DESC`;
    return c.json(list);
  }
  const list = await sql`SELECT l.id, l.periode_bulan, l.periode_tahun, l.total_penerimaan, l.total_penyaluran, l.url_dokumen_pdf, l.status_approval, l.catatan_revisi, l.created_at, n.nama_lembaga FROM laporan_keuangan l JOIN nazhir n ON l.nazhir_id = n.id ORDER BY l.created_at DESC`;
  return c.json(list);
});

app.post('/api/keuangan/approve', async (c) => {
  const { user } = getAuth(c);
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const sql = c.get('sql');
  const data = await parseJsonBody(c, approvalSchema);
  const [laporan] = await sql`UPDATE laporan_keuangan SET status_approval = ${data.status}, catatan_revisi = ${data.catatanRevisi} WHERE id = ${data.id} AND status_approval = 'SUBMITTED' RETURNING id`;
  if (!laporan) return c.json({ error: 'Laporan tidak bisa direview' }, 400);
  return c.json({ success: true });
});

// Dampak routes
app.post('/api/dampak/submit', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, submitDampakSchema);
  const id = crypto.randomUUID();
  await sql`INSERT INTO laporan_dampak_sosial (id, nazhir_id, nama_program, jumlah_penerima, sektor_dampak, deskripsi_dampak, metrik_tambahan)
    VALUES (${id}, ${user.nazhirId}, ${data.namaProgram}, ${data.jumlahPenerima}, ${data.sektorDampak}, ${data.deskripsiDampak}, ${JSON.stringify(data.metrikTambahan ?? {})})`;
  return c.json({ success: true, id });
});

app.get('/api/dampak/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (user.role === 'NAZHIR') {
    const list = await sql`SELECT id, nama_program, jumlah_penerima, sektor_dampak, deskripsi_dampak, metrik_tambahan, created_at FROM laporan_dampak_sosial WHERE nazhir_id = ${user.nazhirId} ORDER BY created_at DESC`;
    return c.json(list);
  }
  const list = await sql`SELECT d.id, d.nama_program, d.jumlah_penerima, d.sektor_dampak, d.deskripsi_dampak, d.metrik_tambahan, d.created_at, n.nama_lembaga FROM laporan_dampak_sosial d JOIN nazhir n ON d.nazhir_id = n.id ORDER BY d.created_at DESC`;
  return c.json(list);
});

// Profile routes
app.get('/api/nazhir/profile', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ profile: null });
  const [profile] = await sql`SELECT id, nama_lembaga, no_reg_bwi, alamat, telepon, status_verifikasi, created_at FROM nazhir WHERE id = ${user.nazhirId} LIMIT 1`;
  return c.json({ profile: profile || null });
});

app.post('/api/nazhir/profile', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const data = await parseJsonBody(c, updateProfileSchema);
  await sql`UPDATE nazhir SET nama_lembaga = ${data.namaLembaga}, alamat = ${data.alamat}, telepon = ${data.telepon} WHERE id = ${user.nazhirId}`;
  return c.json({ success: true });
});

app.get('/api/nazhir/list', async (c) => {
  const { user } = getAuth(c);
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const sql = c.get('sql');
  const list = await sql`SELECT id, nama_lembaga, no_reg_bwi, alamat, telepon, status_verifikasi, created_at FROM nazhir ORDER BY created_at DESC`;
  return c.json(list);
});

app.post('/api/nazhir/verify', async (c) => {
  const { user } = getAuth(c);
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const sql = c.get('sql');
  const data = await parseJsonBody(c, verifyNazhirSchema);
  const [updated] = await sql`UPDATE nazhir SET status_verifikasi = ${data.status} WHERE id = ${data.id} RETURNING id`;
  if (!updated) return c.json({ error: 'Lembaga tidak ditemukan' }, 404);
  return c.json({ success: true });
});

// --- AKUNTANSI / PSAK 412 ---
const assertNotLocked = async (sql: any, nazhirId: string, tahun: number) => {
  const [locked] = await sql`SELECT id FROM lock_period WHERE nazhir_id = ${nazhirId} AND periode_tahun = ${tahun} LIMIT 1`;
  if (locked) throw new HttpError(409, `Periode tahun ${tahun} sudah ditutup (lock).`);
};

const logAudit = async (sql: any, nazhirId: string, userId: string, aksi: string, entitas: string, entitasId: string | null, detail: string | null) => {
  await sql`INSERT INTO audit_trail (id, nazhir_id, user_id, aksi, entitas, entitas_id, detail)
    VALUES (${crypto.randomUUID()}, ${nazhirId}, ${userId}, ${aksi}, ${entitas}, ${entitasId}, ${detail})`;
};

app.post('/api/akuntansi/akun/create', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, createAkunSchema);
  if (data.parentId) {
    const [parent] = await sql`SELECT id FROM akun WHERE id = ${data.parentId} AND nazhir_id = ${user.nazhirId} LIMIT 1`;
    if (!parent) return c.json({ error: 'Akun induk tidak ditemukan' }, 400);
  }
  const id = crypto.randomUUID();
  try {
    await sql`INSERT INTO akun (id, nazhir_id, kode, nama, tipe, saldo_normal, parent_id, is_kas)
      VALUES (${id}, ${user.nazhirId}, ${data.kode}, ${data.nama}, ${data.tipe}, ${data.saldoNormal}, ${data.parentId}, ${data.isKas ? 1 : 0})`;
  } catch {
    return c.json({ error: `Kode akun ${data.kode} sudah dipakai` }, 409);
  }
  await logAudit(sql, user.nazhirId!, user.id, 'CREATE', 'akun', id, data.kode);
  return c.json({ success: true, id });
});

app.get('/api/akuntansi/akun/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const list = await sql`SELECT id, kode, nama, tipe, saldo_normal, parent_id, is_kas FROM akun WHERE nazhir_id = ${user.nazhirId} ORDER BY kode`;
  return c.json(list);
});

app.post('/api/akuntansi/akun/seed-coa', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const existing = await sql`SELECT id FROM akun WHERE nazhir_id = ${user.nazhirId} LIMIT 1`;
  if (existing.length > 0) return c.json({ error: 'Bagan akun sudah ada' }, 409);

  const coa: [string, string, string, string, string | null, boolean][] = [
    ['1000', 'ASET', 'ASET', 'DEBIT', null, false],
    ['1100', 'Kas dan Setara Kas', 'ASET', 'DEBIT', '1000', true],
    ['1200', 'Aset Tetap Wakaf', 'ASET', 'DEBIT', '1000', false],
    ['1300', 'Investasi Wakaf', 'ASET', 'DEBIT', '1000', false],
    ['2000', 'LIABILITAS', 'LIABILITAS', 'KREDIT', null, false],
    ['2100', 'Utang Jangka Pendek', 'LIABILITAS', 'KREDIT', '2000', false],
    ['3000', 'ASET NETO', 'ASET_NETO', 'KREDIT', null, false],
    ['3100', 'Aset Neto Wakaf Permanen', 'ASET_NETO', 'KREDIT', '3000', false],
    ['3200', 'Aset Neto Wakaf Temporer', 'ASET_NETO', 'KREDIT', '3000', false],
    ['4000', 'PENERIMAAN', 'PENDAPATAN', 'KREDIT', null, false],
    ['4100', 'Penerimaan Wakaf Uang', 'PENDAPATAN', 'KREDIT', '4000', false],
    ['4200', 'Penerimaan Wakaf Melalui Uang', 'PENDAPATAN', 'KREDIT', '4000', false],
    ['4300', 'Hasil Pengelolaan Wakaf', 'PENDAPATAN', 'KREDIT', '4000', false],
    ['5000', 'BEBAN & PENYALURAN', 'BEBAN', 'DEBIT', null, false],
    ['5100', 'Penyaluran Manfaat kepada Mauquf Alaih', 'BEBAN', 'DEBIT', '5000', false],
    ['5200', 'Beban Operasional Nazhir', 'BEBAN', 'DEBIT', '5000', false],
    ['5300', 'Beban Penyusutan', 'BEBAN', 'DEBIT', '5000', false],
  ];
  const kodeToId = new Map<string, string>();
  for (const [kode, nama, tipe, saldo, parentKode, isKas] of coa) {
    const id = crypto.randomUUID();
    kodeToId.set(kode, id);
    const parentId = parentKode ? kodeToId.get(parentKode) ?? null : null;
    await sql`INSERT INTO akun (id, nazhir_id, kode, nama, tipe, saldo_normal, parent_id, is_kas)
      VALUES (${id}, ${user.nazhirId}, ${kode}, ${nama}, ${tipe}, ${saldo}, ${parentId}, ${isKas ? 1 : 0})`;
  }
  await logAudit(sql, user.nazhirId!, user.id, 'SEED', 'akun', null, `${coa.length} akun`);
  return c.json({ success: true, count: coa.length });
});

app.post('/api/akuntansi/transaksi/create', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, createTransaksiSchema);
  const tahun = Number(data.tanggal.slice(0, 4));
  await assertNotLocked(sql, user.nazhirId!, tahun);

  const totalDebit = data.baris.reduce((s, b) => s + b.debit, 0);
  const akunIds = [...new Set(data.baris.map((b) => b.akunId))];
  for (const akunId of akunIds) {
    const [ownAccount] = await sql`SELECT id FROM akun WHERE nazhir_id = ${user.nazhirId} AND id = ${akunId} LIMIT 1`;
    if (!ownAccount) return c.json({ error: 'Akun jurnal tidak valid' }, 400);
  }

  const txId = crypto.randomUUID();
  await sql`INSERT INTO transaksi (id, nazhir_id, tanggal, kategori, deskripsi, total, status, dibuat_oleh)
    VALUES (${txId}, ${user.nazhirId}, ${data.tanggal}, ${data.kategori}, ${data.deskripsi}, ${totalDebit}, 'DIAJUKAN', ${user.id})`;
  for (const b of data.baris) {
    await sql`INSERT INTO jurnal_baris (id, transaksi_id, akun_id, debit, kredit)
      VALUES (${crypto.randomUUID()}, ${txId}, ${b.akunId}, ${b.debit}, ${b.kredit})`;
  }
  await logAudit(sql, user.nazhirId!, user.id, 'CREATE', 'transaksi', txId, data.deskripsi);
  return c.json({ success: true, id: txId });
});

app.get('/api/akuntansi/transaksi/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  const status = c.req.query('status');
  if (status && !['DIAJUKAN', 'DISETUJUI', 'DITOLAK'].includes(status)) {
    return c.json({ error: 'Filter status tidak valid' }, 400);
  }
  if (user.role === 'NAZHIR') {
    const list = status
      ? await sql`SELECT id, tanggal, kategori, deskripsi, total, status, catatan_review, created_at FROM transaksi WHERE nazhir_id = ${user.nazhirId} AND status = ${status} ORDER BY tanggal DESC, created_at DESC`
      : await sql`SELECT id, tanggal, kategori, deskripsi, total, status, catatan_review, created_at FROM transaksi WHERE nazhir_id = ${user.nazhirId} ORDER BY tanggal DESC, created_at DESC`;
    return c.json(list);
  }
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const list = status
    ? await sql`SELECT t.id, t.nazhir_id, t.tanggal, t.kategori, t.deskripsi, t.total, t.status, t.catatan_review, t.created_at, n.nama_lembaga FROM transaksi t JOIN nazhir n ON t.nazhir_id = n.id WHERE t.status = ${status} ORDER BY t.tanggal DESC, t.created_at DESC`
    : await sql`SELECT t.id, t.nazhir_id, t.tanggal, t.kategori, t.deskripsi, t.total, t.status, t.catatan_review, t.created_at, n.nama_lembaga FROM transaksi t JOIN nazhir n ON t.nazhir_id = n.id ORDER BY t.created_at DESC`;
  return c.json(list);
});

app.get('/api/akuntansi/transaksi/detail', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  const id = c.req.query('id') || '';
  const [tx] = await sql`SELECT id, nazhir_id, tanggal, kategori, deskripsi, total, status, catatan_review, created_at FROM transaksi WHERE id = ${id} LIMIT 1`;
  if (!tx) return c.json({ error: 'Not found' }, 404);
  if (user.role === 'NAZHIR' && tx.nazhir_id !== user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  if (user.role !== 'NAZHIR' && !isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const baris = await sql`SELECT jb.debit, jb.kredit, a.kode, a.nama FROM jurnal_baris jb JOIN akun a ON jb.akun_id = a.id WHERE jb.transaksi_id = ${id}`;
  return c.json({ transaksi: tx, baris });
});

app.post('/api/akuntansi/transaksi/review', async (c) => {
  const { user } = getAuth(c);
  if (!isReviewer(user.role)) return c.json({ error: 'Forbidden' }, 403);
  const sql = c.get('sql');
  const data = await parseJsonBody(c, reviewTransaksiSchema);
  const [tx] = await sql`SELECT id, nazhir_id, status, tanggal FROM transaksi WHERE id = ${data.id} LIMIT 1`;
  if (!tx || tx.status !== 'DIAJUKAN') return c.json({ error: 'Invalid transaction status' }, 400);
  await assertNotLocked(sql, tx.nazhir_id, Number(String(tx.tanggal).slice(0, 4)));
  await sql`UPDATE transaksi SET status = ${data.status}, disetujui_oleh = ${user.id}, catatan_review = ${data.catatan} WHERE id = ${data.id}`;
  await logAudit(sql, tx.nazhir_id, user.id, data.status, 'transaksi', data.id, data.catatan);
  return c.json({ success: true });
});

app.get('/api/akuntansi/buku-besar', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const akunId = (c.req.query('akunId') || '').trim();
  if (!akunId) return c.json({ error: 'Parameter akunId wajib diisi' }, 400);
  const [ownAccount] = await sql`SELECT id FROM akun WHERE id = ${akunId} AND nazhir_id = ${user.nazhirId} LIMIT 1`;
  if (!ownAccount) return c.json({ error: 'Akun tidak ditemukan' }, 404);
  const rows = await sql`SELECT t.tanggal, t.deskripsi, jb.debit, jb.kredit
    FROM jurnal_baris jb JOIN transaksi t ON jb.transaksi_id = t.id
    WHERE jb.akun_id = ${akunId} AND t.nazhir_id = ${user.nazhirId} AND t.status = 'DISETUJUI'
    ORDER BY t.tanggal ASC, t.created_at ASC`;
  return c.json(rows);
});

app.get('/api/akuntansi/neraca-saldo', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const rows = await sql`SELECT a.kode, a.nama, a.tipe, a.saldo_normal,
      COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.debit ELSE 0 END),0) AS total_debit,
      COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.kredit ELSE 0 END),0) AS total_kredit
    FROM akun a
    LEFT JOIN jurnal_baris jb ON jb.akun_id = a.id
    LEFT JOIN transaksi t ON t.id = jb.transaksi_id AND t.nazhir_id = ${user.nazhirId}
    WHERE a.nazhir_id = ${user.nazhirId}
    GROUP BY a.id ORDER BY a.kode`;
  return c.json(rows);
});

app.get('/api/akuntansi/laporan-psak412', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);

  const tahunRaw = (c.req.query('tahun') || '').trim();
  let tahun: number | null = null;
  if (tahunRaw) {
    if (!/^\d{4}$/.test(tahunRaw)) {
      return c.json({ error: 'Parameter tahun tidak valid' }, 400);
    }
    const parsedYear = Number(tahunRaw);
    if (!Number.isInteger(parsedYear) || parsedYear < 2020 || parsedYear > 2100) {
      return c.json({ error: 'Parameter tahun harus antara 2020 dan 2100' }, 400);
    }
    tahun = parsedYear;
  }

  let rows: any[];
  if (tahun !== null) {
    const cutoff = `${tahun}-12-31`;
    const tahunStr = String(tahun);
    rows = await sql`
      SELECT a.id, a.kode, a.nama, a.tipe, a.saldo_normal,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' AND t.tanggal <= ${cutoff} THEN jb.debit ELSE 0 END), 0) AS d_cum,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' AND t.tanggal <= ${cutoff} THEN jb.kredit ELSE 0 END), 0) AS k_cum,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' AND substr(t.tanggal, 1, 4) = ${tahunStr} THEN jb.debit ELSE 0 END), 0) AS d_per,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' AND substr(t.tanggal, 1, 4) = ${tahunStr} THEN jb.kredit ELSE 0 END), 0) AS k_per
      FROM akun a
      LEFT JOIN jurnal_baris jb ON jb.akun_id = a.id
      LEFT JOIN transaksi t ON t.id = jb.transaksi_id AND t.nazhir_id = ${user.nazhirId}
      WHERE a.nazhir_id = ${user.nazhirId}
      GROUP BY a.id
      ORDER BY a.kode
    `;
  } else {
    rows = await sql`
      SELECT a.id, a.kode, a.nama, a.tipe, a.saldo_normal,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.debit ELSE 0 END), 0) AS d_cum,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.kredit ELSE 0 END), 0) AS k_cum,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.debit ELSE 0 END), 0) AS d_per,
        COALESCE(SUM(CASE WHEN t.status = 'DISETUJUI' THEN jb.kredit ELSE 0 END), 0) AS k_per
      FROM akun a
      LEFT JOIN jurnal_baris jb ON jb.akun_id = a.id
      LEFT JOIN transaksi t ON t.id = jb.transaksi_id AND t.nazhir_id = ${user.nazhirId}
      WHERE a.nazhir_id = ${user.nazhirId}
      GROUP BY a.id
      ORDER BY a.kode
    `;
  }

  const aggCum: Record<string, number> = { ASET: 0, LIABILITAS: 0, ASET_NETO: 0, PENDAPATAN: 0, BEBAN: 0 };
  const aggPer: Record<string, number> = { PENDAPATAN: 0, BEBAN: 0 };
  const detailAset: { id: string; kode: string; nama: string; saldo: number }[] = [];
  const detailLiabilitas: { id: string; kode: string; nama: string; saldo: number }[] = [];
  const detailAsetNeto: { id: string; kode: string; nama: string; saldo: number }[] = [];
  const detailPendapatan: { id: string; kode: string; nama: string; saldo: number }[] = [];
  const detailBeban: { id: string; kode: string; nama: string; saldo: number }[] = [];

  for (const r of rows) {
    const dCum = Number(r.d_cum ?? 0);
    const kCum = Number(r.k_cum ?? 0);
    const dPer = Number(r.d_per ?? 0);
    const kPer = Number(r.k_per ?? 0);
    const debitFirst = r.tipe === 'ASET' || r.tipe === 'BEBAN';
    const saldoCum = debitFirst ? dCum - kCum : kCum - dCum;
    const saldoPer = debitFirst ? dPer - kPer : kPer - dPer;

    aggCum[r.tipe] = (aggCum[r.tipe] ?? 0) + saldoCum;
    if (r.tipe === 'PENDAPATAN' || r.tipe === 'BEBAN') {
      aggPer[r.tipe] = (aggPer[r.tipe] ?? 0) + saldoPer;
    }

    if (r.tipe === 'ASET' && saldoCum !== 0) detailAset.push({ id: r.id, kode: r.kode, nama: r.nama, saldo: saldoCum });
    if (r.tipe === 'LIABILITAS' && saldoCum !== 0) detailLiabilitas.push({ id: r.id, kode: r.kode, nama: r.nama, saldo: saldoCum });
    if (r.tipe === 'ASET_NETO' && saldoCum !== 0) detailAsetNeto.push({ id: r.id, kode: r.kode, nama: r.nama, saldo: saldoCum });
    if (r.tipe === 'PENDAPATAN' && saldoPer !== 0) detailPendapatan.push({ id: r.id, kode: r.kode, nama: r.nama, saldo: saldoPer });
    if (r.tipe === 'BEBAN' && saldoPer !== 0) detailBeban.push({ id: r.id, kode: r.kode, nama: r.nama, saldo: saldoPer });
  }

  const totalAset = aggCum.ASET;
  const totalLiabilitas = aggCum.LIABILITAS;
  const surplusDefisitAkumulasi = aggCum.PENDAPATAN - aggCum.BEBAN;
  const surplusDefisit = aggPer.PENDAPATAN - aggPer.BEBAN;
  const asetNetoAwal = aggCum.ASET_NETO + (surplusDefisitAkumulasi - surplusDefisit);
  const totalAsetNeto = aggCum.ASET_NETO + surplusDefisitAkumulasi;

  return c.json({
    tahun,
    posisiKeuangan: {
      totalAset,
      totalLiabilitas,
      totalAsetNeto,
      asetNetoAwal,
      surplusDefisitAkumulasi,
      balance: totalAset - (totalLiabilitas + totalAsetNeto),
    },
    aktivitas: {
      totalPenerimaan: aggPer.PENDAPATAN,
      totalPenyaluranBeban: aggPer.BEBAN,
      surplusDefisit,
    },
    detailAset,
    detailLiabilitas,
    detailAsetNeto,
    detailPendapatan,
    detailBeban,
  });
});

app.post('/api/akuntansi/aset-tetap/create', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, createAsetTetapSchema);
  const id = crypto.randomUUID();
  await sql`INSERT INTO aset_tetap (id, nazhir_id, nama, kategori, nilai_perolehan, tanggal_perolehan, umur_manfaat_bulan, url_dokumen_legal)
    VALUES (${id}, ${user.nazhirId}, ${data.nama}, ${data.kategori}, ${data.nilaiPerolehan}, ${data.tanggalPerolehan}, ${data.umurManfaatBulan}, ${data.urlDokumenLegal})`;
  await logAudit(sql, user.nazhirId!, user.id, 'CREATE', 'aset_tetap', id, data.nama);
  return c.json({ success: true, id });
});

app.get('/api/akuntansi/aset-tetap/list', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const list = await sql`SELECT id, nama, kategori, nilai_perolehan, tanggal_perolehan, umur_manfaat_bulan, akumulasi_penyusutan, url_dokumen_legal, created_at
    FROM aset_tetap WHERE nazhir_id = ${user.nazhirId} ORDER BY created_at DESC`;
  return c.json(list);
});

app.post('/api/akuntansi/aset-tetap/penyusutan', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, penyusutanSchema);
  await assertNotLocked(sql, user.nazhirId!, data.periodeTahun);
  const aset = await sql`SELECT id, nilai_perolehan, umur_manfaat_bulan, akumulasi_penyusutan FROM aset_tetap
    WHERE nazhir_id = ${user.nazhirId} AND umur_manfaat_bulan > 0`;
  let diproses = 0;
  for (const a of aset as any[]) {
    const sudah = await sql`SELECT id FROM penyusutan_log WHERE aset_tetap_id = ${a.id} AND periode_bulan = ${data.periodeBulan} AND periode_tahun = ${data.periodeTahun} LIMIT 1`;
    if (sudah.length > 0) continue;
    const nilai = penyusutanBulanan(Number(a.nilai_perolehan), Number(a.umur_manfaat_bulan), Number(a.akumulasi_penyusutan));
    if (nilai <= 0) continue;
    const logId = crypto.randomUUID();
    await sql`INSERT INTO penyusutan_log (id, aset_tetap_id, periode_bulan, periode_tahun, nilai_penyusutan)
      VALUES (${logId}, ${a.id}, ${data.periodeBulan}, ${data.periodeTahun}, ${nilai})`;
    await sql`UPDATE aset_tetap SET akumulasi_penyusutan = akumulasi_penyusutan + ${nilai} WHERE id = ${a.id}`;
    diproses++;
  }
  await logAudit(sql, user.nazhirId!, user.id, 'PENYUSUTAN', 'aset_tetap', null, `${data.periodeBulan}/${data.periodeTahun}: ${diproses} aset`);
  return c.json({ success: true, diproses });
});

app.get('/api/akuntansi/aset-tetap/penyusutan-log', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const logs = await sql`
    SELECT pl.id, pl.aset_tetap_id, a.nama AS nama_aset, pl.periode_bulan, pl.periode_tahun, pl.nilai_penyusutan, pl.created_at
    FROM penyusutan_log pl
    JOIN aset_tetap a ON pl.aset_tetap_id = a.id
    WHERE a.nazhir_id = ${user.nazhirId}
    ORDER BY pl.periode_tahun DESC, pl.periode_bulan DESC, pl.created_at DESC
    LIMIT 100
  `;
  return c.json(logs);
});

app.post('/api/akuntansi/tutup-buku', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  await assertVerifiedNazhir(sql, user);
  const data = await parseJsonBody(c, tutupBukuSchema);
  const [pending] = await sql`SELECT id FROM transaksi WHERE nazhir_id = ${user.nazhirId} AND status = 'DIAJUKAN' AND substr(tanggal,1,4) = ${String(data.periodeTahun)} LIMIT 1`;
  if (pending) return c.json({ error: 'Masih ada transaksi DIAJUKAN di tahun ini. Review dulu.' }, 400);
  try {
    await sql`INSERT INTO lock_period (id, nazhir_id, periode_tahun, dikunci_oleh) VALUES (${crypto.randomUUID()}, ${user.nazhirId}, ${data.periodeTahun}, ${user.id})`;
  } catch {
    return c.json({ error: 'Periode ini sudah ditutup' }, 409);
  }
  await logAudit(sql, user.nazhirId!, user.id, 'LOCK', 'lock_period', null, String(data.periodeTahun));
  return c.json({ success: true });
});

app.get('/api/akuntansi/lock-period', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const list = await sql`SELECT id, periode_tahun, created_at FROM lock_period WHERE nazhir_id = ${user.nazhirId} ORDER BY periode_tahun DESC`;
  return c.json(list);
});

app.get('/api/akuntansi/audit-trail', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  if (!user.nazhirId) return c.json({ error: 'Forbidden' }, 403);
  const list = await sql`SELECT aksi, entitas, entitas_id, detail, created_at FROM audit_trail WHERE nazhir_id = ${user.nazhirId} ORDER BY created_at DESC LIMIT 200`;
  return c.json(list);
});

// File upload / static routes
app.post('/api/upload', async (c) => {
  const { user } = getAuth(c);
  const sql = c.get('sql');
  const bucket = getBucket(c);
  if (!bucket) return c.json({ error: 'Penyimpanan R2 tidak terkonfigurasi' }, 500);
  await assertVerifiedNazhir(sql, user);

  try {
    const formData = await c.req.formData();
    const file = formData.get('file') as File;
    if (!file) return c.json({ error: 'File tidak ditemukan' }, 400);
    if (file.size > 10 * 1024 * 1024) return c.json({ error: 'Ukuran file maksimal 10MB' }, 413);

    const uploadTypes: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const fileExtension = uploadTypes[file.type];
    if (!fileExtension) return c.json({ error: 'Tipe file tidak didukung' }, 415);
    const uniqueKey = `${user.nazhirId}/${crypto.randomUUID()}.${fileExtension}`;
    const arrayBuffer = await file.arrayBuffer();

    await bucket.put(uniqueKey, arrayBuffer, {
      httpMetadata: { contentType: file.type },
      customMetadata: { uploaderUserId: user.id, nazhirId: user.nazhirId, fileName: file.name },
    });

    return c.json({ success: true, url: `/api/files/${uniqueKey}` });
  } catch (error: any) {
    return c.json({ error: 'Gagal mengunggah berkas: ' + error.message }, 500);
  }
});

app.get('/api/files/*', async (c) => {
  const { user } = getAuth(c);
  const bucket = getBucket(c);
  if (!bucket) return c.text('Penyimpanan R2 tidak terkonfigurasi', 500);

  const url = new URL(c.req.url);
  const key = url.pathname.replace(/^\/api\/files\//, '');
  if (!key) return c.text('File tidak ditemukan', 404);

  const fileNazhirId = key.split('/')[0];
  const hasAccess = user.role === 'ADMIN_ANI' || user.role === 'VERIFIKATOR' || (user.role === 'NAZHIR' && user.nazhirId === fileNazhirId);
  if (!hasAccess) return c.text('Forbidden', 403);

  try {
    const fileObject = await bucket.get(key);
    if (!fileObject) return c.text('Berkas tidak ditemukan', 404);

    const headers = new Headers();
    fileObject.writeHttpMetadata(headers);
    headers.set('etag', fileObject.httpEtag);
    headers.set('Cache-Control', 'private, max-age=3600');
    return new Response(fileObject.body, { headers });
  } catch (error: any) {
    return c.text('Gagal mengambil berkas: ' + error.message, 500);
  }
});

export { app };

// Main Astro API Router match wrapper
export const ALL: APIRoute = async (context) => {
  return app.fetch(context.request, env as any, context.locals.cfContext);
};
