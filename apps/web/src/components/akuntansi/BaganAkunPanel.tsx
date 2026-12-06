import React, { useState } from 'react';
import { trpc } from '../../trpc/client';
import type { Akun } from './format';

export default function BaganAkunPanel({
  akun,
  isVerified,
  onReload,
}: {
  akun: Akun[];
  isVerified: boolean;
  onReload: () => Promise<void>;
}) {
  const [kode, setKode] = useState('');
  const [nama, setNama] = useState('');
  const [tipe, setTipe] = useState<'ASET' | 'LIABILITAS' | 'ASET_NETO' | 'PENDAPATAN' | 'BEBAN'>('ASET');
  const [saldoNormal, setSaldoNormal] = useState<'DEBIT' | 'KREDIT'>('DEBIT');
  const [parentId, setParentId] = useState('');
  const [isKas, setIsKas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const parentOptions = akun.filter((a) => !a.parent_id);

  const handleTipeChange = (nextTipe: typeof tipe) => {
    setTipe(nextTipe);
    setSaldoNormal(nextTipe === 'ASET' || nextTipe === 'BEBAN' ? 'DEBIT' : 'KREDIT');
  };

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await trpc.akuntansi.createAkun.mutate({
        kode: kode.trim(),
        nama: nama.trim(),
        tipe,
        saldoNormal,
        parentId: parentId || null,
        isKas,
      });
      setKode('');
      setNama('');
      setParentId('');
      setIsKas(false);
      setMsg({ type: 'ok', text: 'Akun baru berhasil ditambahkan.' });
      await onReload();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Gagal menambah akun.' });
    } finally {
      setSaving(false);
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

      <form onSubmit={handleCreate} className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-4">
        <div className="text-sm font-bold text-white">+ Tambah Akun Custom</div>
        <div className="grid md:grid-cols-3 gap-3">
          <input
            type="text"
            value={kode}
            onChange={(e) => setKode(e.target.value)}
            placeholder="Kode (mis. 1110)"
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
            required
          />
          <input
            type="text"
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            placeholder="Nama akun"
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
            required
          />
          <select
            value={tipe}
            onChange={(e: any) => handleTipeChange(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
          >
            <option value="ASET">ASET</option>
            <option value="LIABILITAS">LIABILITAS</option>
            <option value="ASET_NETO">ASET_NETO</option>
            <option value="PENDAPATAN">PENDAPATAN</option>
            <option value="BEBAN">BEBAN</option>
          </select>
        </div>

        <div className="grid md:grid-cols-3 gap-3 items-center">
          <select
            value={saldoNormal}
            onChange={(e: any) => setSaldoNormal(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
          >
            <option value="DEBIT">Saldo Normal: DEBIT</option>
            <option value="KREDIT">Saldo Normal: KREDIT</option>
          </select>

          <select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200"
          >
            <option value="">Akun Induk (Opsional)</option>
            {parentOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.kode} — {p.nama}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={isKas} onChange={(e) => setIsKas(e.target.checked)} className="rounded" />
            <span>Tandai sebagai Akun Kas / Setara Kas</span>
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!isVerified || saving}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'Menyimpan...' : 'Simpan Akun'}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="bg-slate-900/60 text-slate-400 text-xs uppercase border-b border-slate-800">
              <th className="p-3">Kode</th>
              <th className="p-3">Nama Akun</th>
              <th className="p-3">Tipe</th>
              <th className="p-3">Saldo Normal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900">
            {akun.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-6 text-center text-slate-500 italic">
                  Belum ada bagan akun. Klik &quot;Buat Bagan Akun Standar&quot; atau tambahkan akun baru.
                </td>
              </tr>
            ) : (
              akun.map((a) => (
                <tr key={a.id} className={!a.parent_id ? 'bg-slate-900/30 font-bold' : ''}>
                  <td className="p-3 font-mono text-xs text-emerald-400">{a.kode}</td>
                  <td className="p-3 text-slate-200">
                    <span className={a.parent_id ? 'pl-4' : ''}>{a.nama}</span>
                    {a.is_kas === 1 && (
                      <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-teal-500/10 border border-teal-500/20 text-teal-300 font-bold">
                        KAS
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-xs text-slate-400">{a.tipe}</td>
                  <td className="p-3 text-xs text-slate-300">{a.saldo_normal}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
