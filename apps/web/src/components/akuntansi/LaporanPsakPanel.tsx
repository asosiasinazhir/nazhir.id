import React, { useEffect, useState } from 'react';
import { trpc } from '../../trpc/client';
import { rp } from './format';

export default function LaporanPsakPanel({ initialData }: { initialData: any }) {
  const [tahun, setTahun] = useState<string>('');
  const [report, setReport] = useState<any>(initialData);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!tahun) {
      setReport(initialData);
      return;
    }
    let active = true;
    setLoading(true);
    setErrMsg(null);
    trpc.akuntansi.laporanPsak412
      .query({ tahun: Number(tahun) })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((e: any) => {
        if (active) setErrMsg(e.message || 'Gagal memuat laporan PSAK 412.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tahun, initialData]);

  const posisi = report?.posisiKeuangan || {};
  const aktivitas = report?.aktivitas || {};
  const detailAset: any[] = report?.detailAset || [];
  const detailLiabilitas: any[] = report?.detailLiabilitas || [];
  const detailAsetNeto: any[] = report?.detailAsetNeto || [];
  const detailPendapatan: any[] = report?.detailPendapatan || [];
  const detailBeban: any[] = report?.detailBeban || [];

  return (
    <div className="space-y-6 printable-report">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-slate-400 uppercase">Periode Laporan:</label>
          <select
            value={tahun}
            onChange={(e) => setTahun(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="">Semua Periode (Akumulatif)</option>
            <option value="2025">Tahun Buku 2025</option>
            <option value="2026">Tahun Buku 2026</option>
            <option value="2027">Tahun Buku 2027</option>
            <option value="2028">Tahun Buku 2028</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
        >
          Cetak / Simpan PDF
        </button>
      </div>

      {errMsg && <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">{errMsg}</div>}
      {loading && <div className="text-xs text-slate-400">Menghitung laporan PSAK 412...</div>}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Laporan Posisi Keuangan */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5 space-y-4">
          <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
            <div>
              <h4 className="text-base font-bold text-white">Laporan Posisi Keuangan (Neraca Wakaf)</h4>
              <p className="text-xs text-slate-400">
                {tahun ? `Posisi per 31 Desember ${tahun}` : 'Posisi Akumulatif Seluruh Periode'}
              </p>
            </div>
            <span
              className={`px-2 py-0.5 text-xs font-bold rounded ${
                (posisi.balance ?? 0) === 0
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
              }`}
            >
              {(posisi.balance ?? 0) === 0 ? 'BALANCE' : `Selisih ${rp(posisi.balance)}`}
            </span>
          </div>

          <div className="space-y-3 text-sm">
            <div>
              <div className="text-xs font-bold text-emerald-400 uppercase mb-1">Aset</div>
              {detailAset.length === 0 ? (
                <div className="text-xs text-slate-500 italic">Belum ada saldo aset</div>
              ) : (
                detailAset.map((item) => (
                  <div key={item.id} className="flex justify-between py-1 text-slate-300">
                    <span>{item.kode} — {item.nama}</span>
                    <span>{rp(item.saldo)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-white">
                <span>Total Aset</span>
                <span>{rp(posisi.totalAset ?? 0)}</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-amber-400 uppercase mb-1">Liabilitas</div>
              {detailLiabilitas.length === 0 ? (
                <div className="text-xs text-slate-500 italic">Tidak ada liabilitas</div>
              ) : (
                detailLiabilitas.map((item) => (
                  <div key={item.id} className="flex justify-between py-1 text-slate-300">
                    <span>{item.kode} — {item.nama}</span>
                    <span>{rp(item.saldo)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-white">
                <span>Total Liabilitas</span>
                <span>{rp(posisi.totalLiabilitas ?? 0)}</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-teal-400 uppercase mb-1">Aset Neto Wakaf</div>
              {detailAsetNeto.map((item) => (
                <div key={item.id} className="flex justify-between py-1 text-slate-300">
                  <span>{item.kode} — {item.nama}</span>
                  <span>{rp(item.saldo)}</span>
                </div>
              ))}
              <div className="flex justify-between py-1 text-slate-300">
                <span>Akumulasi Surplus / Defisit Aktivitas</span>
                <span>{rp(posisi.surplusDefisitAkumulasi ?? aktivitas.surplusDefisit ?? 0)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-white">
                <span>Total Aset Neto</span>
                <span>{rp(posisi.totalAsetNeto ?? 0)}</span>
              </div>
            </div>

            <div className="flex justify-between pt-3 border-t-2 border-slate-700 font-black text-emerald-400">
              <span>Total Liabilitas + Aset Neto</span>
              <span>{rp((posisi.totalLiabilitas ?? 0) + (posisi.totalAsetNeto ?? 0))}</span>
            </div>
          </div>
        </div>

        {/* Laporan Aktivitas */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5 space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h4 className="text-base font-bold text-white">Laporan Aktivitas Wakaf (PSAK 412)</h4>
            <p className="text-xs text-slate-400">
              {tahun ? `Periode Tahun Buku ${tahun}` : 'Akumulatif Seluruh Periode'}
            </p>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <div className="text-xs font-bold text-emerald-400 uppercase mb-1">Penerimaan &amp; Hasil Pengelolaan</div>
              {detailPendapatan.length === 0 ? (
                <div className="text-xs text-slate-500 italic">Belum ada penerimaan</div>
              ) : (
                detailPendapatan.map((item) => (
                  <div key={item.id} className="flex justify-between py-1 text-slate-300">
                    <span>{item.kode} — {item.nama}</span>
                    <span>{rp(item.saldo)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-white">
                <span>Total Penerimaan</span>
                <span>{rp(aktivitas.totalPenerimaan ?? 0)}</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-rose-400 uppercase mb-1">Penyaluran Manfaat &amp; Beban</div>
              {detailBeban.length === 0 ? (
                <div className="text-xs text-slate-500 italic">Belum ada beban atau penyaluran</div>
              ) : (
                detailBeban.map((item) => (
                  <div key={item.id} className="flex justify-between py-1 text-slate-300">
                    <span>{item.kode} — {item.nama}</span>
                    <span>{rp(item.saldo)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-2 border-t border-slate-800 font-bold text-white">
                <span>Total Penyaluran &amp; Beban</span>
                <span>{rp(aktivitas.totalPenyaluranBeban ?? 0)}</span>
              </div>
            </div>

            <div className="flex justify-between pt-3 border-t-2 border-slate-700 font-black text-lg text-emerald-400">
              <span>Surplus / (Defisit) Periode</span>
              <span>{rp(aktivitas.surplusDefisit ?? 0)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
