import React, { useEffect, useMemo, useState } from 'react';
import { trpc } from '../trpc/client';
import { type Akun, rp } from './akuntansi/format';
import ReviewQueuePanel from './akuntansi/ReviewQueuePanel';
import BaganAkunPanel from './akuntansi/BaganAkunPanel';
import BukuBesarPanel from './akuntansi/BukuBesarPanel';
import LaporanPsakPanel from './akuntansi/LaporanPsakPanel';
import AsetTetapPanel from './akuntansi/AsetTetapPanel';
import TutupBukuAuditPanel from './akuntansi/TutupBukuAuditPanel';

type Row = { akunId: string; debit: string; kredit: string };
type AkunTab = 'jurnal' | 'coa' | 'bukubesar' | 'laporan' | 'asettetap' | 'audit';

export default function AkuntansiDashboard({ role, nazhirStatus }: { role: string; nazhirStatus?: string }) {
  if (role === 'ADMIN_ANI' || role === 'VERIFIKATOR') {
    return <ReviewQueuePanel />;
  }

  const isVerified = role === 'NAZHIR' && nazhirStatus === 'VERIFIED';

  const [tab, setTab] = useState<AkunTab>('jurnal');
  const [akun, setAkun] = useState<Akun[]>([]);
  const [neraca, setNeraca] = useState<any[]>([]);
  const [psak, setPsak] = useState<any>(null);
  const [transaksi, setTransaksi] = useState<any[]>([]);
  const [txStatusFilter, setTxStatusFilter] = useState<'ALL' | 'DIAJUKAN' | 'DISETUJUI' | 'DITOLAK'>('ALL');
  const [detailData, setDetailData] = useState<{ transaksi: any; baris: any[] } | null>(null);

  const [tanggal, setTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [kategori, setKategori] = useState<'PENERIMAAN' | 'PENGELOLAAN' | 'PENYALURAN' | 'UMUM'>('PENERIMAAN');
  const [deskripsi, setDeskripsi] = useState('');
  const [rows, setRows] = useState<Row[]>([
    { akunId: '', debit: '', kredit: '' },
    { akunId: '', debit: '', kredit: '' },
  ]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const totals = useMemo(() => {
    const debit = rows.reduce((s, r) => s + Number(r.debit || 0), 0);
    const kredit = rows.reduce((s, r) => s + Number(r.kredit || 0), 0);
    return { debit, kredit, balance: debit - kredit };
  }, [rows]);

  const filteredTransaksi = useMemo(() => {
    if (txStatusFilter === 'ALL') return transaksi;
    return transaksi.filter((t) => t.status === txStatusFilter);
  }, [transaksi, txStatusFilter]);

  async function load() {
    setLoading(true);
    setMsg(null);
    try {
      const [akunRes, neracaRes, psakRes, trxRes] = await Promise.all([
        trpc.akuntansi.listAkun.query(),
        trpc.akuntansi.neracaSaldo.query(),
        trpc.akuntansi.laporanPsak412.query(),
        trpc.akuntansi.listTransaksi.query(),
      ]);
      setAkun(akunRes as Akun[]);
      setNeraca(neracaRes as any[]);
      setPsak(psakRes);
      setTransaksi(trxRes as any[]);
    } catch (e: any) {
      setMsg(e.message || 'Gagal memuat modul akuntansi. Pastikan akun Nazhir sudah VERIFIED.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function seedCoa() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await trpc.akuntansi.seedCoaStandar.mutate();
      setMsg(`Bagan akun standar dibuat: ${res.count} akun.`);
      await load();
    } catch (e: any) {
      setMsg(e.message || 'Gagal membuat bagan akun.');
    } finally {
      setLoading(false);
    }
  }

  async function submitTransaksi(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      await trpc.akuntansi.createTransaksi.mutate({
        tanggal,
        kategori,
        deskripsi,
        baris: rows.map((r) => ({ akunId: r.akunId, debit: Number(r.debit || 0), kredit: Number(r.kredit || 0) })),
      });
      setMsg('Transaksi tersimpan sebagai DIAJUKAN. Menunggu persetujuan checker.');
      setDeskripsi('');
      setRows([
        { akunId: '', debit: '', kredit: '' },
        { akunId: '', debit: '', kredit: '' },
      ]);
      await load();
    } catch (e: any) {
      setMsg(e.message || 'Gagal menyimpan transaksi.');
    } finally {
      setLoading(false);
    }
  }

  async function openDetail(id: string) {
    try {
      const res = await trpc.akuntansi.getTransaksiDetail.query({ id });
      setDetailData(res);
    } catch (e: any) {
      setMsg(e.message || 'Gagal memuat detail transaksi.');
    }
  }

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const tabs: { key: AkunTab; label: string }[] = [
    { key: 'jurnal', label: 'Ringkasan & Jurnal' },
    { key: 'coa', label: 'Bagan Akun' },
    { key: 'bukubesar', label: 'Buku Besar & Neraca Saldo' },
    { key: 'laporan', label: 'Laporan PSAK 412' },
    { key: 'asettetap', label: 'Aset Tetap & Penyusutan' },
    { key: 'audit', label: 'Tutup Buku & Audit' },
  ];

  return (
    <section className="border border-emerald-500/20 bg-emerald-950/5 rounded-2xl p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 no-print">
        <div>
          <h3 className="text-xl font-black text-white">AkunWakaf — Akuntansi PSAK 412</h3>
          <p className="text-sm text-slate-400">Input jurnal double-entry, buku besar, aset tetap, dan laporan keuangan standar PSAK 412.</p>
        </div>
        {isVerified && akun.length === 0 && (
          <button
            onClick={seedCoa}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
          >
            Buat Bagan Akun Standar
          </button>
        )}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3 no-print">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              tab === item.key
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-slate-900/70 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {msg && <div className="p-3 rounded-lg border border-slate-800 bg-slate-950 text-sm text-slate-300 no-print">{msg}</div>}

      {tab === 'jurnal' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
              <div className="text-xs text-slate-500 font-bold uppercase">Total Aset</div>
              <div className="text-2xl font-black text-white">{rp(psak?.posisiKeuangan?.totalAset ?? 0)}</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
              <div className="text-xs text-slate-500 font-bold uppercase">Surplus / Defisit</div>
              <div className="text-2xl font-black text-emerald-400">{rp(psak?.aktivitas?.surplusDefisit ?? 0)}</div>
            </div>
            <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
              <div className="text-xs text-slate-500 font-bold uppercase">Selisih Balance</div>
              <div className={`text-2xl font-black ${(psak?.posisiKeuangan?.balance ?? 0) === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {rp(psak?.posisiKeuangan?.balance ?? 0)}
              </div>
            </div>
          </div>

          {isVerified && akun.length > 0 && (
            <form onSubmit={submitTransaksi} className="space-y-4 p-4 rounded-xl bg-slate-950/40 border border-slate-800">
              <div className="grid md:grid-cols-3 gap-3">
                <input
                  type="date"
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                  required
                />
                <select
                  value={kategori}
                  onChange={(e: any) => setKategori(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                >
                  <option value="PENERIMAAN">Penerimaan</option>
                  <option value="PENGELOLAAN">Pengelolaan</option>
                  <option value="PENYALURAN">Penyaluran</option>
                  <option value="UMUM">Umum</option>
                </select>
                <input
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  placeholder="Deskripsi transaksi"
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                  required
                />
              </div>

              <div className="space-y-2">
                {rows.map((r, i) => (
                  <div key={i} className="grid md:grid-cols-[1fr_160px_160px_44px] gap-2">
                    <select
                      value={r.akunId}
                      onChange={(e) => setRow(i, { akunId: e.target.value })}
                      className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                      required
                    >
                      <option value="">Pilih akun</option>
                      {akun.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.kode} — {a.nama}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={r.debit}
                      onChange={(e) => setRow(i, { debit: e.target.value, kredit: e.target.value ? '' : r.kredit })}
                      placeholder="Debit"
                      className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                    />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={r.kredit}
                      onChange={(e) => setRow(i, { kredit: e.target.value, debit: e.target.value ? '' : r.debit })}
                      placeholder="Kredit"
                      className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                    />
                    <button
                      type="button"
                      disabled={rows.length <= 2}
                      onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
                      className="rounded-lg bg-slate-800 disabled:opacity-40 text-slate-300 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 items-center justify-between text-sm">
                <button
                  type="button"
                  onClick={() => setRows([...rows, { akunId: '', debit: '', kredit: '' }])}
                  className="px-3 py-2 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
                >
                  + Baris
                </button>
                <div className={totals.balance === 0 && totals.debit > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  Debit {rp(totals.debit)} / Kredit {rp(totals.kredit)} / Selisih {rp(totals.balance)}
                </div>
                <button
                  disabled={loading || totals.balance !== 0 || totals.debit <= 0}
                  className="px-4 py-2 rounded-xl bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold cursor-pointer"
                >
                  Simpan Jurnal
                </button>
              </div>
            </form>
          )}

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="p-3 bg-slate-900/60 text-sm font-bold text-white">Neraca Saldo Ringkas</div>
              <table className="w-full text-sm">
                <tbody>
                  {neraca.map((r, i) => (
                    <tr key={i} className="border-t border-slate-900">
                      <td className="p-3 text-slate-300">{r.kode} {r.nama}</td>
                      <td className="p-3 text-right text-emerald-400">{rp(r.total_debit)}</td>
                      <td className="p-3 text-right text-amber-400">{rp(r.total_kredit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-800 overflow-hidden">
              <div className="p-3 bg-slate-900/60 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">Daftar Transaksi Jurnal</span>
                <select
                  value={txStatusFilter}
                  onChange={(e: any) => setTxStatusFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200"
                >
                  <option value="ALL">Semua</option>
                  <option value="DIAJUKAN">DIAJUKAN</option>
                  <option value="DISETUJUI">DISETUJUI</option>
                  <option value="DITOLAK">DITOLAK</option>
                </select>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {filteredTransaksi.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-slate-500 italic">Belum ada transaksi jurnal.</td>
                    </tr>
                  ) : (
                    filteredTransaksi.slice(0, 12).map((t) => (
                      <tr key={t.id} className="border-t border-slate-900">
                        <td className="p-3 text-slate-400 font-mono text-xs">{t.tanggal}</td>
                        <td className="p-3 text-slate-200">
                          <div>{t.deskripsi}</div>
                          {t.catatan_review && <div className="text-xs text-rose-400 italic">{t.catatan_review}</div>}
                        </td>
                        <td className="p-3 text-right text-slate-300">{rp(t.total)}</td>
                        <td className="p-3 text-right space-x-2 whitespace-nowrap">
                          <span
                            className={`text-xs font-bold ${
                              t.status === 'DISETUJUI'
                                ? 'text-emerald-400'
                                : t.status === 'DITOLAK'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            {t.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => openDetail(t.id)}
                            className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 text-xs cursor-pointer"
                          >
                            Detail
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'coa' && <BaganAkunPanel akun={akun} isVerified={isVerified} onReload={load} />}
      {tab === 'bukubesar' && <BukuBesarPanel akun={akun} neraca={neraca} />}
      {tab === 'laporan' && <LaporanPsakPanel initialData={psak} />}
      {tab === 'asettetap' && <AsetTetapPanel isVerified={isVerified} />}
      {tab === 'audit' && <TutupBukuAuditPanel isVerified={isVerified} onReload={load} />}

      {/* Modal Detail Transaksi */}
      {detailData && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-xl w-full shadow-2xl space-y-4">
            <div className="flex justify-between items-start gap-4">
              <div>
                <h4 className="text-lg font-bold text-white">Detail Baris Jurnal</h4>
                <p className="text-xs text-slate-400">
                  {detailData.transaksi.tanggal} · {detailData.transaksi.kategori} · {detailData.transaksi.status}
                </p>
                <p className="text-sm text-slate-200 mt-1">{detailData.transaksi.deskripsi}</p>
                {detailData.transaksi.catatan_review && (
                  <p className="text-xs text-rose-400 mt-1 italic">Catatan checker: {detailData.transaksi.catatan_review}</p>
                )}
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
                    <th className="p-3 text-left">Akun</th>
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
          </div>
        </div>
      )}
    </section>
  );
}
