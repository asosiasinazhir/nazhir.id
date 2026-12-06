import React, { useEffect, useMemo, useState } from 'react';
import { trpc } from '../../trpc/client';
import { rp } from './format';

export default function ReviewQueuePanel() {
  const [list, setList] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<'DIAJUKAN' | 'DISETUJUI' | 'DITOLAK' | 'ALL'>('DIAJUKAN');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Detail modal state
  const [detailData, setDetailData] = useState<{ transaksi: any; baris: any[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Reject modal state
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectDesc, setRejectDesc] = useState('');
  const [rejectCatatan, setRejectCatatan] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [filtered, allRows] = await Promise.all([
        statusFilter === 'ALL'
          ? trpc.akuntansi.listTransaksi.query()
          : trpc.akuntansi.listTransaksi.query({ status: statusFilter }),
        trpc.akuntansi.listTransaksi.query({ status: 'DIAJUKAN' }),
      ]);
      setList(filtered as any[]);
      setPendingCount((allRows as any[]).length);
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal memuat antrean review jurnal.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [statusFilter]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((t) =>
      [t.nama_lembaga, t.deskripsi, t.kategori, t.tanggal].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }, [list, searchQuery]);

  async function openDetail(id: string) {
    setDetailLoading(true);
    setMsg(null);
    try {
      const res = await trpc.akuntansi.getTransaksiDetail.query({ id });
      setDetailData(res);
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal memuat detail jurnal.' });
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleApprove(id: string) {
    setLoading(true);
    setMsg(null);
    try {
      await trpc.akuntansi.reviewTransaksi.mutate({ id, status: 'DISETUJUI' });
      setMsg({ type: 'ok', text: 'Transaksi disetujui (DISETUJUI) dan masuk ke Buku Besar & Neraca.' });
      setDetailData(null);
      await load();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal menyetujui transaksi.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectId) return;
    if (!rejectCatatan.trim()) {
      setMsg({ type: 'err', text: 'Catatan penolakan wajib diisi.' });
      return;
    }
    setLoading(true);
    setMsg(null);
    try {
      await trpc.akuntansi.reviewTransaksi.mutate({
        id: rejectId,
        status: 'DITOLAK',
        catatan: rejectCatatan.trim(),
      });
      setRejectId(null);
      setRejectCatatan('');
      setDetailData(null);
      setMsg({ type: 'ok', text: 'Transaksi ditolak (DITOLAK) beserta catatan revisi.' });
      await load();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal menolak transaksi.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="border border-emerald-500/20 bg-emerald-950/5 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-black text-white">Review Jurnal AkunWakaf (PSAK 412)</h3>
            {pendingCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {pendingCount} Menunggu
              </span>
            )}
          </div>
          <p className="text-sm text-slate-400">Pemeriksaan maker-checker jurnal double-entry sebelum dibukukan ke Neraca Saldo &amp; PSAK 412.</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari lembaga, deskripsi, atau kategori..."
          className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2 text-xs text-slate-200"
        />
        <select
          value={statusFilter}
          onChange={(e: any) => setStatusFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="DIAJUKAN">Menunggu Review (DIAJUKAN)</option>
          <option value="DISETUJUI">Disetujui (DISETUJUI)</option>
          <option value="DITOLAK">Ditolak (DITOLAK)</option>
          <option value="ALL">Semua Status</option>
        </select>
      </div>

      {msg && (
        <div
          className={`p-3 rounded-lg border text-sm ${
            msg.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="rounded-xl border border-slate-800 overflow-x-auto bg-slate-950/30">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Memuat antrean jurnal...</div>
        ) : filteredList.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 italic">Tidak ada jurnal pada filter status ini.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-slate-400 text-xs uppercase">
                <th className="p-3">Tanggal</th>
                <th className="p-3">Lembaga</th>
                <th className="p-3">Kategori</th>
                <th className="p-3">Deskripsi</th>
                <th className="p-3 text-right">Nominal</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900">
              {filteredList.map((t) => (
                <tr key={t.id} className="hover:bg-slate-900/20">
                  <td className="p-3 text-slate-400 font-mono text-xs">{t.tanggal}</td>
                  <td className="p-3 text-slate-200 font-semibold">{t.nama_lembaga}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-300">
                      {t.kategori}
                    </span>
                  </td>
                  <td className="p-3 text-slate-300">
                    <div>{t.deskripsi}</div>
                    {t.catatan_review && <div className="text-xs text-rose-400 italic mt-0.5">Catatan: {t.catatan_review}</div>}
                  </td>
                  <td className="p-3 text-right font-semibold text-white">{rp(t.total)}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold border ${
                        t.status === 'DISETUJUI'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : t.status === 'DITOLAK'
                            ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openDetail(t.id)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      {detailLoading ? '...' : 'Detail'}
                    </button>
                    {t.status === 'DIAJUKAN' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApprove(t.id)}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Setujui
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(t.id);
                            setRejectDesc(t.deskripsi);
                            setRejectCatatan('');
                          }}
                          className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Tolak
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Detail Jurnal Modal */}
      {detailData && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4">
            <div className="flex justify-between items-start gap-4">
              <div>
                <h4 className="text-lg font-bold text-white">Detail Baris Jurnal</h4>
                <p className="text-xs text-slate-400">
                  {detailData.transaksi.tanggal} · {detailData.transaksi.kategori} · {detailData.transaksi.deskripsi}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="px-2.5 py-1 rounded bg-slate-800 text-slate-300 text-xs cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-950 text-slate-400 text-xs">
                    <th className="p-3 text-left">Kode &amp; Nama Akun</th>
                    <th className="p-3 text-right">Debit</th>
                    <th className="p-3 text-right">Kredit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {detailData.baris.map((b, i) => (
                    <tr key={i}>
                      <td className="p-3 text-slate-200">{b.kode} — {b.nama}</td>
                      <td className="p-3 text-right text-emerald-400">{b.debit > 0 ? rp(b.debit) : '-'}</td>
                      <td className="p-3 text-right text-amber-400">{b.kredit > 0 ? rp(b.kredit) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detailData.transaksi.status === 'DIAJUKAN' && (
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleApprove(detailData.transaksi.id)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  Setujui Jurnal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRejectId(detailData.transaksi.id);
                    setRejectDesc(detailData.transaksi.deskripsi);
                    setRejectCatatan('');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  Tolak Jurnal
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectId && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h4 className="text-lg font-bold text-white">Tolak Transaksi Jurnal</h4>
            <p className="text-xs text-slate-400">Catatan revisi wajib diisi untuk jurnal: <strong className="text-slate-200">{rejectDesc}</strong></p>
            <form onSubmit={handleConfirmReject} className="space-y-4">
              <textarea
                value={rejectCatatan}
                onChange={(e) => setRejectCatatan(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 h-24 resize-none"
                placeholder="Contoh: Klasifikasi akun belum sesuai PSAK 412..."
                required
              />
              <div className="flex gap-3">
                <button type="submit" className="flex-1 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-sm font-bold cursor-pointer">
                  Kirim Penolakan
                </button>
                <button type="button" onClick={() => setRejectId(null)} className="flex-1 py-2 bg-slate-800 text-slate-300 rounded-lg text-sm font-bold cursor-pointer">
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
