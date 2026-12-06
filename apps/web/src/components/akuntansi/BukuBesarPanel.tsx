import React, { useEffect, useMemo, useState } from 'react';
import { trpc } from '../../trpc/client';
import { type Akun, rp } from './format';

export default function BukuBesarPanel({ akun, neraca }: { akun: Akun[]; neraca: any[] }) {
  const [selectedAkunId, setSelectedAkunId] = useState(akun[0]?.id || '');
  const [ledgerRows, setLedgerRows] = useState<any[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAkunId && akun.length > 0) {
      setSelectedAkunId(akun[0].id);
    }
  }, [akun]);

  useEffect(() => {
    if (!selectedAkunId) {
      setLedgerRows([]);
      return;
    }
    let active = true;
    setLoadingLedger(true);
    setErrMsg(null);
    trpc.akuntansi.bukuBesar
      .query({ akunId: selectedAkunId })
      .then((rows) => {
        if (active) setLedgerRows(rows as any[]);
      })
      .catch((e: any) => {
        if (active) setErrMsg(e.message || 'Gagal memuat buku besar.');
      })
      .finally(() => {
        if (active) setLoadingLedger(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAkunId]);

  const selectedAkun = akun.find((a) => a.id === selectedAkunId);

  const ledgerWithBalance = useMemo(() => {
    let running = 0;
    const isDebitNormal = selectedAkun?.saldo_normal !== 'KREDIT';
    return ledgerRows.map((row) => {
      const d = Number(row.debit || 0);
      const k = Number(row.kredit || 0);
      running += isDebitNormal ? d - k : k - d;
      return { ...row, saldoBerjalan: running };
    });
  }, [ledgerRows, selectedAkun]);

  const neracaTotals = useMemo(() => {
    return neraca.reduce(
      (acc, r) => ({
        debit: acc.debit + Number(r.total_debit || 0),
        kredit: acc.kredit + Number(r.total_kredit || 0),
      }),
      { debit: 0, kredit: 0 }
    );
  }, [neraca]);

  return (
    <div className="space-y-6">
      {/* Buku Besar */}
      <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/40 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-white">Buku Besar (General Ledger)</h4>
            <p className="text-xs text-slate-400">Hanya menampilkan mutasi transaksi berstatus DISETUJUI.</p>
          </div>
          <select
            value={selectedAkunId}
            onChange={(e) => setSelectedAkunId(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 min-w-[260px]"
          >
            {akun.length === 0 ? (
              <option value="">Belum ada akun</option>
            ) : (
              akun.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.kode} — {a.nama} ({a.saldo_normal})
                </option>
              ))
            )}
          </select>
        </div>

        {errMsg && <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">{errMsg}</div>}

        <div className="rounded-xl border border-slate-800 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-slate-900/60 text-slate-400 text-xs uppercase border-b border-slate-800">
                <th className="p-3">Tanggal</th>
                <th className="p-3">Keterangan</th>
                <th className="p-3 text-right">Debit</th>
                <th className="p-3 text-right">Kredit</th>
                <th className="p-3 text-right">Saldo Berjalan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900">
              {loadingLedger ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">Memuat buku besar...</td>
                </tr>
              ) : ledgerWithBalance.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500 italic">Belum ada mutasi DISETUJUI pada akun ini.</td>
                </tr>
              ) : (
                ledgerWithBalance.map((row, idx) => (
                  <tr key={idx}>
                    <td className="p-3 font-mono text-xs text-slate-400">{row.tanggal}</td>
                    <td className="p-3 text-slate-200">{row.deskripsi}</td>
                    <td className="p-3 text-right text-emerald-400">{row.debit > 0 ? rp(row.debit) : '-'}</td>
                    <td className="p-3 text-right text-amber-400">{row.kredit > 0 ? rp(row.kredit) : '-'}</td>
                    <td className="p-3 text-right font-semibold text-white">{rp(row.saldoBerjalan)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Neraca Saldo */}
      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        <div className="p-3 bg-slate-900/60 text-sm font-bold text-white flex justify-between items-center">
          <span>Neraca Saldo (Trial Balance)</span>
          <span className="text-xs font-normal text-slate-400">Transaksi DISETUJUI</span>
        </div>
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-t border-slate-800">
              <th className="p-3">Kode</th>
              <th className="p-3">Nama Akun</th>
              <th className="p-3">Tipe</th>
              <th className="p-3 text-right">Total Debit</th>
              <th className="p-3 text-right">Total Kredit</th>
              <th className="p-3 text-right">Saldo Akhir</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900">
            {neraca.map((r, i) => {
              const d = Number(r.total_debit || 0);
              const k = Number(r.total_kredit || 0);
              const saldo = r.saldo_normal === 'DEBIT' ? d - k : k - d;
              return (
                <tr key={i}>
                  <td className="p-3 font-mono text-xs text-emerald-400">{r.kode}</td>
                  <td className="p-3 text-slate-200">{r.nama}</td>
                  <td className="p-3 text-xs text-slate-400">{r.tipe}</td>
                  <td className="p-3 text-right text-emerald-400">{rp(d)}</td>
                  <td className="p-3 text-right text-amber-400">{rp(k)}</td>
                  <td className="p-3 text-right font-semibold text-white">{rp(saldo)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-800 bg-slate-900/50 font-bold">
              <td colSpan={3} className="p-3 text-white">Total Neraca Saldo</td>
              <td className="p-3 text-right text-emerald-400">{rp(neracaTotals.debit)}</td>
              <td className="p-3 text-right text-amber-400">{rp(neracaTotals.kredit)}</td>
              <td className="p-3 text-right text-xs text-slate-300">
                {neracaTotals.debit === neracaTotals.kredit ? 'BALANCE' : 'SELISIH'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
