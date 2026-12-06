import React, { useEffect, useState } from 'react';
import { trpc } from '../../trpc/client';
import { rp } from './format';

export default function AsetTetapPanel({ isVerified }: { isVerified: boolean }) {
  const [list, setList] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create form
  const [nama, setNama] = useState('');
  const [kategori, setKategori] = useState<'TANAH' | 'BANGUNAN' | 'KENDARAAN' | 'RUMAH_MAKAN' | 'GREEN_HOUSE' | 'LAINNYA'>('KENDARAAN');
  const [nilaiPerolehan, setNilaiPerolehan] = useState('');
  const [tanggalPerolehan, setTanggalPerolehan] = useState(new Date().toISOString().slice(0, 10));
  const [umurManfaatBulan, setUmurManfaatBulan] = useState('60');
  const [fileLegal, setFileLegal] = useState<File | null>(null);

  // Depreciation form
  const [periodeBulan, setPeriodeBulan] = useState(new Date().getMonth() + 1);
  const [periodeTahun, setPeriodeTahun] = useState(2026);

  async function load() {
    setLoading(true);
    try {
      const [asetRes, logRes] = await Promise.all([
        trpc.akuntansi.listAsetTetap.query(),
        trpc.akuntansi.listPenyusutanLog.query(),
      ]);
      setList(asetRes as any[]);
      setLogs(logRes as any[]);
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal memuat daftar aset tetap.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function uploadLegalDoc(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(data.error || 'Gagal mengunggah dokumen legal.');
    return data.url;
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      let urlDokumenLegal: string | null = null;
      if (fileLegal) {
        urlDokumenLegal = await uploadLegalDoc(fileLegal);
      }
      await trpc.akuntansi.createAsetTetap.mutate({
        nama: nama.trim(),
        kategori,
        nilaiPerolehan: parseInt(nilaiPerolehan, 10),
        tanggalPerolehan,
        umurManfaatBulan: parseInt(umurManfaatBulan || '0', 10),
        urlDokumenLegal,
      });
      setNama('');
      setNilaiPerolehan('');
      setUmurManfaatBulan('60');
      setFileLegal(null);
      setMsg({ type: 'ok', text: 'Aset tetap wakaf berhasil dicatat.' });
      await load();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal menyimpan aset tetap.' });
    } finally {
      setLoading(false);
    }
  }

  async function handlePenyusutan(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      const res = await trpc.akuntansi.jalankanPenyusutan.mutate({
        periodeBulan: Number(periodeBulan),
        periodeTahun: Number(periodeTahun),
      });
      setMsg({
        type: 'ok',
        text: `Penyusutan periode ${periodeBulan}/${periodeTahun} selesai: ${res.diproses} aset diproses.`,
      });
      await load();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal menjalankan penyusutan.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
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

      <div className="grid lg:grid-cols-[1.3fr_0.7fr] gap-4">
        <form onSubmit={handleCreate} className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-3">
          <div className="text-sm font-bold text-white">+ Tambah Aset Tetap Wakaf</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="Nama aset tetap (mis. Ambulans Wakaf)"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
              required
            />
            <select
              value={kategori}
              onChange={(e: any) => setKategori(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
            >
              <option value="TANAH">TANAH</option>
              <option value="BANGUNAN">BANGUNAN</option>
              <option value="KENDARAAN">KENDARAAN</option>
              <option value="RUMAH_MAKAN">RUMAH MAKAN</option>
              <option value="GREEN_HOUSE">GREEN HOUSE</option>
              <option value="LAINNYA">LAINNYA</option>
            </select>
            <input
              type="number"
              min="0"
              step="1"
              value={nilaiPerolehan}
              onChange={(e) => setNilaiPerolehan(e.target.value)}
              placeholder="Nilai perolehan (IDR bulat)"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
              required
            />
            <input
              type="date"
              value={tanggalPerolehan}
              onChange={(e) => setTanggalPerolehan(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
              required
            />
            <input
              type="number"
              min="0"
              max="1200"
              step="1"
              value={umurManfaatBulan}
              onChange={(e) => setUmurManfaatBulan(e.target.value)}
              placeholder="Umur manfaat (bulan, 0=tidak disusutkan)"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
              required
            />
            <input
              type="file"
              accept="application/pdf,image/*"
              onChange={(e) => setFileLegal(e.target.files ? e.target.files[0] : null)}
              className="text-xs text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-slate-800 file:text-slate-200"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!isVerified || loading}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer"
            >
              Simpan Aset Tetap
            </button>
          </div>
        </form>

        <form onSubmit={handlePenyusutan} className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="text-sm font-bold text-white">Jalankan Penyusutan Garis Lurus</div>
            <p className="text-xs text-slate-400">Idempoten per aset per periode bulan/tahun.</p>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={periodeBulan}
                onChange={(e) => setPeriodeBulan(parseInt(e.target.value, 10))}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>Bulan {i + 1}</option>
                ))}
              </select>
              <input
                type="number"
                min="2020"
                max="2100"
                value={periodeTahun}
                onChange={(e) => setPeriodeTahun(parseInt(e.target.value, 10))}
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
                required
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={!isVerified || loading}
            className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer"
          >
            Hitung &amp; Catat Penyusutan
          </button>
        </form>
      </div>

      {/* Register Aset Tetap */}
      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        <div className="p-3 bg-slate-900/60 text-sm font-bold text-white">Daftar Aset Tetap Wakaf</div>
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-t border-slate-800">
              <th className="p-3">Nama &amp; Kategori</th>
              <th className="p-3">Tgl Perolehan</th>
              <th className="p-3 text-right">Nilai Perolehan</th>
              <th className="p-3 text-right">Akumulasi Susut</th>
              <th className="p-3 text-right">Nilai Buku</th>
              <th className="p-3">Dokumen</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900">
            {list.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500 italic">Belum ada aset tetap tercatat.</td>
              </tr>
            ) : (
              list.map((a) => {
                const nilaiBuku = Number(a.nilai_perolehan || 0) - Number(a.akumulasi_penyusutan || 0);
                return (
                  <tr key={a.id}>
                    <td className="p-3">
                      <div className="font-semibold text-white">{a.nama}</div>
                      <div className="text-xs text-slate-400">{a.kategori} · {a.umur_manfaat_bulan} bln</div>
                    </td>
                    <td className="p-3 text-xs font-mono text-slate-400">{a.tanggal_perolehan}</td>
                    <td className="p-3 text-right text-slate-200">{rp(a.nilai_perolehan)}</td>
                    <td className="p-3 text-right text-amber-400">{rp(a.akumulasi_penyusutan)}</td>
                    <td className="p-3 text-right font-bold text-emerald-400">{rp(nilaiBuku)}</td>
                    <td className="p-3 text-xs">
                      {a.url_dokumen_legal ? (
                        <a href={a.url_dokumen_legal} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline">
                          Lihat Dokumen
                        </a>
                      ) : (
                        <span className="text-slate-600">-</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Log Penyusutan */}
      {logs.length > 0 && (
        <div className="rounded-xl border border-slate-800 overflow-x-auto">
          <div className="p-3 bg-slate-900/60 text-sm font-bold text-white">Riwayat Penyusutan Bulanan</div>
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-t border-slate-800">
                <th className="p-3">Periode</th>
                <th className="p-3">Nama Aset</th>
                <th className="p-3 text-right">Nilai Penyusutan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="p-3 text-xs font-mono text-slate-400">{l.periode_bulan}/{l.periode_tahun}</td>
                  <td className="p-3 text-slate-200">{l.nama_aset}</td>
                  <td className="p-3 text-right text-amber-400 font-semibold">{rp(l.nilai_penyusutan)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
