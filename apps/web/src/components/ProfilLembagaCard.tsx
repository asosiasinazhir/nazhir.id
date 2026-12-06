import React, { useState } from 'react';
import { trpc } from '../trpc/client';

export interface NazhirProfile {
  id: string;
  nama_lembaga: string;
  no_reg_bwi: string;
  alamat: string;
  telepon?: string | null;
  status_verifikasi: string;
  created_at?: string;
}

export default function ProfilLembagaCard({ initialProfile }: { initialProfile: NazhirProfile | null }) {
  const [profile, setProfile] = useState<NazhirProfile | null>(initialProfile);
  const [editing, setEditing] = useState(false);
  const [namaLembaga, setNamaLembaga] = useState(initialProfile?.nama_lembaga || '');
  const [alamat, setAlamat] = useState(initialProfile?.alamat || '');
  const [telepon, setTelepon] = useState(initialProfile?.telepon || '');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!profile) {
    return (
      <div className="border border-slate-900 bg-slate-950/20 rounded-xl p-6 space-y-4">
        <h3 className="text-lg font-bold text-white border-b border-slate-900 pb-3">Profil Lembaga</h3>
        <p className="text-slate-500 text-sm italic">Profil lembaga tidak ditemukan.</p>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await trpc.nazhir.updateProfile.mutate({
        namaLembaga,
        alamat,
        telepon: telepon.trim() || null,
      });
      setProfile({
        ...profile,
        nama_lembaga: namaLembaga.trim(),
        alamat: alamat.trim(),
        telepon: telepon.trim() || null,
      });
      setEditing(false);
      setSuccessMsg('Profil lembaga berhasil diperbarui.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-slate-900 bg-slate-950/20 rounded-xl p-6 space-y-5">
      <div className="flex items-center justify-between border-b border-slate-900 pb-3">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <svg className="w-5 h-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
          Profil Lembaga
        </h3>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setNamaLembaga(profile.nama_lembaga);
              setAlamat(profile.alamat);
              setTelepon(profile.telepon || '');
              setErrorMsg(null);
              setSuccessMsg(null);
              setEditing(true);
            }}
            className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-emerald-400 cursor-pointer"
          >
            Edit Profil
          </button>
        )}
      </div>

      {profile.status_verifikasi !== 'VERIFIED' && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs leading-relaxed">
          Status verifikasi lembaga: <strong>{profile.status_verifikasi}</strong>. Fitur input aset, laporan keuangan, dampak sosial, dan AkunWakaf akan aktif setelah disetujui Admin/Verifikator ANI.
        </div>
      )}

      {errorMsg && <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">{errorMsg}</div>}
      {successMsg && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs">{successMsg}</div>}

      {editing ? (
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          <div>
            <label className="block text-xs text-slate-400 font-semibold uppercase tracking-wider mb-1">Nama Lembaga</label>
            <input
              type="text"
              value={namaLembaga}
              onChange={(e) => setNamaLembaga(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none focus:border-emerald-500"
              minLength={3}
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Nomor Registrasi BWI (Tetap)</label>
            <input
              type="text"
              value={profile.no_reg_bwi}
              disabled
              className="w-full bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-2 text-slate-400 font-mono text-xs cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 font-semibold uppercase tracking-wider mb-1">Alamat</label>
            <textarea
              value={alamat}
              onChange={(e) => setAlamat(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 text-sm h-20 resize-none focus:outline-none focus:border-emerald-500"
              minLength={5}
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 font-semibold uppercase tracking-wider mb-1">Telepon</label>
            <input
              type="tel"
              value={telepon}
              onChange={(e) => setTelepon(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none focus:border-emerald-500"
              placeholder="021xxxxxx / 08xxxxxx"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
            >
              Batal
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4 text-sm">
          <div>
            <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Nama Lembaga</div>
            <div className="text-slate-200 font-medium">{profile.nama_lembaga}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Nomor Registrasi BWI</div>
            <div className="text-slate-200 font-mono">{profile.no_reg_bwi}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Alamat</div>
            <div className="text-slate-400 leading-relaxed">{profile.alamat}</div>
          </div>
          {profile.telepon && (
            <div>
              <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Telepon</div>
              <div className="text-slate-200">{profile.telepon}</div>
            </div>
          )}
          {profile.status_verifikasi === 'VERIFIED' && (
            <div className="pt-2 border-t border-slate-900">
              <a
                href={`/nazhir/${profile.id}`}
                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 hover:text-emerald-300"
              >
                Lihat Profil Publik ↗
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
