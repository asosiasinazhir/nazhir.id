import React, { useEffect, useState } from 'react';
import { trpc } from '../../trpc/client';

export default function TutupBukuAuditPanel({
  isVerified,
  onReload,
}: {
  isVerified: boolean;
  onReload: () => Promise<void>;
}) {
  const [locks, setLocks] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [tahun, setTahun] = useState(2026);
  const [confirmLock, setConfirmLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [lockRes, auditRes] = await Promise.all([
        trpc.akuntansi.listLockPeriod.query(),
        trpc.akuntansi.auditTrail.query(),
      ]);
      setLocks(lockRes as any[]);
      setAudit(auditRes as any[]);
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal memuat tutup buku dan audit trail.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleTutupBuku() {
    setLoading(true);
    setMsg(null);
    try {
      await trpc.akuntansi.tutupBuku.mutate({ periodeTahun: Number(tahun) });
      setConfirmLock(false);
      setMsg({ type: 'ok', text: `Tahun buku ${tahun} resmi dikunci (lock).` });
      await load();
      await onReload();
    } catch (e: any) {
      setConfirmLock(false);
      setMsg({ type: 'err', text: e.message || 'Gagal menutup buku.' });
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

      <div className="p-5 rounded-xl border border-slate-800 bg-slate-950/40 space-y-4">
        <div>
          <h4 className="text-sm font-bold text-white">Tutup Buku Tahunan (Lock Period)</h4>
          <p className="text-xs text-slate-400">
            Mengunci tahun buku mencegah penambahan jurnal atau penyusutan pada tahun tersebut. Pastikan seluruh transaksi tahun bersangkutan sudah direview (tidak ada status DIAJUKAN).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="number"
            min="2020"
            max="2100"
            value={tahun}
            onChange={(e) => setTahun(parseInt(e.target.value, 10))}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 w-32"
          />
          {!confirmLock ? (
            <button
              type="button"
              disabled={!isVerified || loading}
              onClick={() => setConfirmLock(true)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer"
            >
              Tutup Buku Tahun {tahun}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-amber-300">Yakin kunci tahun {tahun}?</span>
              <button
                type="button"
                onClick={handleTutupBuku}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Kunci Permanen
              </button>
              <button
                type="button"
                onClick={() => setConfirmLock(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <span className="text-xs text-slate-500">Tahun Terkunci:</span>
          {locks.length === 0 ? (
            <span className="text-xs text-slate-500 italic">Belum ada periode ditutup.</span>
          ) : (
            locks.map((l) => (
              <span
                key={l.id}
                className="px-2.5 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-bold font-mono"
              >
                {l.periode_tahun} (LOCKED)
              </span>
            ))
          )}
        </div>
      </div>

      {/* waqf-chain Compatibility Callout */}
      <div className="p-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[11px] font-bold">
              waqf-governance-anchor-v1
            </span>
            <span className="text-xs font-bold text-white">
              Kompatibilitas Anchor Kriptografis waqf-chain
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Jejak kunci periode &amp; audit akuntansi PSAK 412 ini selaras dengan kontrak{' '}
            <code className="font-mono text-emerald-300">waqf-governance-anchor-v1</code> (rantai SHA-256,{' '}
            <code className="font-mono text-emerald-300">sub_ledger_merkle_root</code>, batas hak kelola Nazhir &le; 10% UU No. 41/2004, dan subsidi penuh MDR 100%) untuk verifikasi publik di portal audit <strong className="text-white">waqf-chain</strong>.
          </p>
        </div>
        <span className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-mono text-emerald-300 shrink-0 self-start sm:self-center">
          SHA-256 Merkle Ready
        </span>
      </div>

      {/* Audit Trail */}
      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        <div className="p-3 bg-slate-900/60 text-sm font-bold text-white">Audit Trail Aktivitas Akuntansi</div>
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-t border-slate-800">
              <th className="p-3">Waktu</th>
              <th className="p-3">Aksi</th>
              <th className="p-3">Entitas</th>
              <th className="p-3">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900">
            {audit.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-6 text-center text-slate-500 italic">Belum ada log audit.</td>
              </tr>
            ) : (
              audit.map((a, idx) => (
                <tr key={idx}>
                  <td className="p-3 text-xs font-mono text-slate-400">{a.created_at}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-xs font-bold text-emerald-400">
                      {a.aksi}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-slate-300">{a.entitas}</td>
                  <td className="p-3 text-xs text-slate-400">{a.detail || '-'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
