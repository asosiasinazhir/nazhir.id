import React, { useEffect, useMemo, useState } from 'react';
import { trpc } from '../trpc/client';

type Tab = 'aset' | 'keuangan' | 'dampak' | 'nazhir';

interface RejectTarget {
  id: string;
  type: 'aset' | 'keuangan';
  label: string;
}

export default function TransactionDashboard({ role, nazhirStatus }: { role: string; nazhirStatus?: string }) {
  const isReviewer = role === 'ADMIN_ANI' || role === 'VERIFIKATOR';
  const isVerifiedNazhir = role === 'NAZHIR' && nazhirStatus === 'VERIFIED';

  const [activeTab, setActiveTab] = useState<Tab>(role === 'NAZHIR' ? 'aset' : 'nazhir');
  const [showModal, setShowModal] = useState<'aset' | 'keuangan' | 'dampak' | null>(null);
  const [editingAsetId, setEditingAsetId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<RejectTarget | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);
  const [pendingCounts, setPendingCounts] = useState<{ nazhir: number; aset: number; keuangan: number }>({
    nazhir: 0,
    aset: 0,
    keuangan: 0,
  });

  // Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sektorFilter, setSektorFilter] = useState('ALL');

  // Form states - Aset
  const [tipeAset, setTipeAset] = useState<'TANAH' | 'BANGUNAN' | 'UANG' | 'SURAT_BERHARGA'>('TANAH');
  const [namaAset, setNamaAset] = useState('');
  const [nilaiEstimasi, setNilaiEstimasi] = useState('');
  const [luasTanah, setLuasTanah] = useState('');
  const [luasBangunan, setLuasBangunan] = useState('');
  const [alamatAset, setAlamatAset] = useState('');
  const [fileSertifikat, setFileSertifikat] = useState<File | null>(null);

  // Form states - Keuangan
  const [periodeBulan, setPeriodeBulan] = useState(new Date().getMonth() + 1);
  const [periodeTahun, setPeriodeTahun] = useState(2026);
  const [totalPenerimaan, setTotalPenerimaan] = useState('');
  const [totalPenyaluran, setTotalPenyaluran] = useState('');
  const [filePdf, setFilePdf] = useState<File | null>(null);

  // Form states - Dampak
  const [namaProgram, setNamaProgram] = useState('');
  const [jumlahPenerima, setJumlahPenerima] = useState('');
  const [sektorDampak, setSektorDampak] = useState<'PENDIDIKAN' | 'KESEHATAN' | 'EKONOMI' | 'SOSIAL'>('PENDIDIKAN');
  const [deskripsiDampak, setDeskripsiDampak] = useState('');

  // UI feedback states
  const [uploadProgress, setUploadProgress] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchPendingCounts = async () => {
    if (!isReviewer) return;
    try {
      const [nList, aList, kList] = await Promise.all([
        trpc.nazhir.listNazhir.query(),
        trpc.aset.getAsetList.query(),
        trpc.keuangan.getLaporanList.query(),
      ]);
      setPendingCounts({
        nazhir: (nList as any[]).filter((x) => x.status_verifikasi === 'PENDING').length,
        aset: (aList as any[]).filter((x) => x.status_approval === 'SUBMITTED').length,
        keuangan: (kList as any[]).filter((x) => x.status_approval === 'SUBMITTED').length,
      });
    } catch (_) {}
  };

  const fetchData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (activeTab === 'aset') {
        const res = await trpc.aset.getAsetList.query();
        setData(res);
      } else if (activeTab === 'keuangan') {
        const res = await trpc.keuangan.getLaporanList.query();
        setData(res);
      } else if (activeTab === 'dampak') {
        const res = await trpc.dampak.getDampakList.query();
        setData(res);
      } else if (activeTab === 'nazhir') {
        const res = await trpc.nazhir.listNazhir.query();
        setData(res);
      }
      if (isReviewer) {
        fetchPendingCounts();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSektorFilter('ALL');
    fetchData();
  }, [activeTab]);

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.filter((item) => {
      if (activeTab === 'aset' && statusFilter !== 'ALL' && item.status_approval !== statusFilter) return false;
      if (activeTab === 'keuangan' && statusFilter !== 'ALL' && item.status_approval !== statusFilter) return false;
      if (activeTab === 'nazhir' && statusFilter !== 'ALL' && item.status_verifikasi !== statusFilter) return false;
      if (activeTab === 'dampak' && sektorFilter !== 'ALL' && item.sektor_dampak !== sektorFilter) return false;

      if (!q) return true;
      const haystack = [
        item.nama_lembaga,
        item.no_reg_bwi,
        item.alamat,
        item.nama_aset,
        item.tipe_aset,
        item.alamat_aset,
        item.nama_program,
        item.deskripsi_dampak,
        item.sektor_dampak,
        item.periode_bulan && item.periode_tahun ? `${item.periode_bulan}/${item.periode_tahun}` : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [data, activeTab, searchQuery, statusFilter, sektorFilter]);

  const uploadFile = async (file: File): Promise<string> => {
    setUploadProgress(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const result = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        throw new Error(result.error || 'Gagal mengunggah berkas.');
      }
      return result.url;
    } finally {
      setUploadProgress(false);
    }
  };

  const resetAsetForm = () => {
    setEditingAsetId(null);
    setTipeAset('TANAH');
    setNamaAset('');
    setNilaiEstimasi('');
    setLuasTanah('');
    setLuasBangunan('');
    setAlamatAset('');
    setFileSertifikat(null);
  };

  const openCreateModal = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (activeTab === 'aset') {
      resetAsetForm();
    } else if (activeTab === 'keuangan') {
      setTotalPenerimaan('');
      setTotalPenyaluran('');
      setFilePdf(null);
    }
    if (activeTab !== 'nazhir') setShowModal(activeTab);
  };

  const openEditAsetModal = (item: any) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditingAsetId(item.id);
    setTipeAset(item.tipe_aset);
    setNamaAset(item.nama_aset || '');
    setNilaiEstimasi(String(item.nilai_estimasi ?? ''));
    setLuasTanah(item.luas_tanah !== null && item.luas_tanah !== undefined ? String(item.luas_tanah) : '');
    setLuasBangunan(item.luas_bangunan !== null && item.luas_bangunan !== undefined ? String(item.luas_bangunan) : '');
    setAlamatAset(item.alamat_aset || '');
    setFileSertifikat(null);
    setShowModal('aset');
  };

  const openResubmitKeuanganModal = (item: any) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setPeriodeBulan(Number(item.periode_bulan));
    setPeriodeTahun(Number(item.periode_tahun));
    setTotalPenerimaan(String(item.total_penerimaan ?? ''));
    setTotalPenyaluran(String(item.total_penyaluran ?? ''));
    setFilePdf(null);
    setShowModal('keuangan');
  };

  const handleSaveAset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      let urlSertifikat: string | null = null;
      if (fileSertifikat) {
        urlSertifikat = await uploadFile(fileSertifikat);
      }

      const payload = {
        tipeAset,
        namaAset,
        nilaiEstimasi: parseFloat(nilaiEstimasi),
        luasTanah: luasTanah ? parseFloat(luasTanah) : null,
        luasBangunan: luasBangunan ? parseFloat(luasBangunan) : null,
        alamatAset: alamatAset || null,
        urlSertifikat,
      };

      if (editingAsetId) {
        await trpc.aset.updateAset.mutate({ id: editingAsetId, ...payload });
        setSuccessMsg('Data aset berhasil diperbarui sebagai DRAFT.');
      } else {
        await trpc.aset.createAset.mutate(payload);
        setSuccessMsg('Aset baru berhasil disimpan sebagai DRAFT.');
      }

      setShowModal(null);
      resetAsetForm();
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menyimpan aset.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendLaporan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (!filePdf) {
        throw new Error('Berkas PDF wajib diunggah.');
      }
      const urlDokumenPdf = await uploadFile(filePdf);

      await trpc.keuangan.submitLaporan.mutate({
        periodeBulan: parseInt(periodeBulan.toString(), 10),
        periodeTahun: parseInt(periodeTahun.toString(), 10),
        totalPenerimaan: parseFloat(totalPenerimaan),
        totalPenyaluran: parseFloat(totalPenyaluran),
        urlDokumenPdf,
      });

      setShowModal(null);
      setTotalPenerimaan('');
      setTotalPenyaluran('');
      setFilePdf(null);
      setSuccessMsg('Laporan keuangan berhasil dikirim untuk verifikasi.');
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengirim laporan.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendDampak = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      await trpc.dampak.submitDampak.mutate({
        namaProgram,
        jumlahPenerima: parseInt(jumlahPenerima, 10),
        sektorDampak,
        deskripsiDampak,
      });

      setShowModal(null);
      setNamaProgram('');
      setJumlahPenerima('');
      setDeskripsiDampak('');
      setSuccessMsg('Laporan dampak sosial berhasil ditambahkan.');
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengirim laporan dampak.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitAset = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      await trpc.aset.submitAset.mutate({ id });
      setSuccessMsg('Aset berhasil diajukan ke antrean verifikasi ANI.');
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengajukan aset.');
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (id: string, type: 'aset' | 'keuangan', status: 'APPROVED' | 'REJECTED', reason?: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (type === 'aset') {
        await trpc.aset.approveAset.mutate({ id, status, catatanRevisi: reason || null });
      } else {
        await trpc.keuangan.approveLaporan.mutate({ id, status, catatanRevisi: reason || null });
      }
      setSuccessMsg(`Pengajuan ${type === 'aset' ? 'aset' : 'laporan keuangan'} ditandai sebagai ${status}.`);
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengubah status.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setErrorMsg('Catatan revisi wajib diisi saat menolak pengajuan.');
      return;
    }
    const target = rejectTarget;
    setRejectTarget(null);
    setRejectReason('');
    await handleApprove(target.id, target.type, 'REJECTED', trimmed);
  };

  const handleVerifyNazhir = async (id: string, status: 'VERIFIED' | 'REJECTED') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      await trpc.nazhir.verifyNazhir.mutate({ id, status });
      setSuccessMsg(`Status lembaga Nazhir diperbarui menjadi ${status}.`);
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memverifikasi lembaga.');
    } finally {
      setLoading(false);
    }
  };

  const formatRupiah = (val: number | string) => {
    const num = typeof val === 'string' ? parseFloat(val) : val;
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(num || 0);
  };

  const getStatusBadge = (status: string) => {
    const colors = {
      DRAFT: 'bg-slate-800 text-slate-400 border-slate-700/50',
      PENDING: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      SUBMITTED: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      APPROVED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
      VERIFIED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
      REJECTED: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
    };
    return (
      <span className={`px-2.5 py-1 text-xs font-bold border rounded-md uppercase tracking-wider ${colors[status as keyof typeof colors] || 'bg-slate-800'}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Tab Selectors */}
      <div className="flex flex-wrap border-b border-slate-900 pb-px gap-6">
        {isReviewer && (
          <button
            onClick={() => setActiveTab('nazhir')}
            className={`pb-4 text-sm font-semibold tracking-wide border-b-2 transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'nazhir' ? 'border-emerald-500 text-emerald-400 font-bold' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>Daftar Nazhir</span>
            {pendingCounts.nazhir > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {pendingCounts.nazhir}
              </span>
            )}
          </button>
        )}
        <button
          onClick={() => setActiveTab('aset')}
          className={`pb-4 text-sm font-semibold tracking-wide border-b-2 transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'aset' ? 'border-emerald-500 text-emerald-400 font-bold' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>Aset Wakaf</span>
          {isReviewer && pendingCounts.aset > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {pendingCounts.aset}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('keuangan')}
          className={`pb-4 text-sm font-semibold tracking-wide border-b-2 transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'keuangan' ? 'border-emerald-500 text-emerald-400 font-bold' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>Laporan Keuangan</span>
          {isReviewer && pendingCounts.keuangan > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {pendingCounts.keuangan}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('dampak')}
          className={`pb-4 text-sm font-semibold tracking-wide border-b-2 transition-all cursor-pointer ${
            activeTab === 'dampak' ? 'border-emerald-500 text-emerald-400 font-bold' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Dampak Sosial
        </button>
      </div>

      {/* Action Header */}
      <div className="flex flex-wrap justify-between items-center gap-4">
        <h3 className="text-lg font-bold text-white uppercase tracking-wider">
          Daftar {activeTab === 'aset' ? 'Aset Wakaf' : activeTab === 'keuangan' ? 'Laporan Keuangan' : activeTab === 'dampak' ? 'Laporan Dampak' : 'Nazhir Terdaftar'}
        </h3>
        {role === 'NAZHIR' && activeTab !== 'nazhir' && (
          <button
            onClick={openCreateModal}
            disabled={!isVerifiedNazhir}
            title={!isVerifiedNazhir ? 'Menunggu verifikasi Admin ANI' : undefined}
            className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg shadow transition duration-200 cursor-pointer"
          >
            {activeTab === 'aset' ? '+ Tambah Aset' : activeTab === 'keuangan' ? '+ Kirim Laporan' : '+ Laporkan Dampak'}
          </button>
        )}
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama, lembaga, alamat, atau keterangan..."
          className="flex-1 bg-slate-950/70 border border-slate-800 rounded-lg px-3.5 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
        />
        {activeTab === 'nazhir' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">Semua Status</option>
            <option value="PENDING">PENDING</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        )}
        {activeTab === 'aset' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">Semua Status</option>
            <option value="DRAFT">DRAFT</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="APPROVED">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        )}
        {activeTab === 'keuangan' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">Semua Status</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="APPROVED">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        )}
        {activeTab === 'dampak' && (
          <select
            value={sektorFilter}
            onChange={(e) => setSektorFilter(e.target.value)}
            className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="ALL">Semua Sektor</option>
            <option value="PENDIDIKAN">PENDIDIKAN</option>
            <option value="KESEHATAN">KESEHATAN</option>
            <option value="EKONOMI">EKONOMI</option>
            <option value="SOSIAL">SOSIAL</option>
          </select>
        )}
      </div>

      {/* Feedback banners */}
      {errorMsg && (
        <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm flex gap-2">
          <span>⚠️ {errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm flex gap-2">
          <span>✓ {successMsg}</span>
        </div>
      )}

      {/* Main Table / List */}
      <div className="border border-slate-900 bg-slate-950/20 rounded-xl overflow-hidden shadow-lg">
        {loading ? (
          <div className="flex justify-center items-center py-20">
            <svg className="animate-spin h-8 w-8 text-emerald-500" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
          </div>
        ) : filteredData.length === 0 ? (
          <div className="text-center py-16 text-slate-500 text-sm italic">
            Belum ada data yang sesuai filter untuk modul ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-900 bg-slate-900/30 text-slate-400 font-medium">
                  {activeTab === 'aset' && (
                    <>
                      {role !== 'NAZHIR' && <th className="p-4">Nazhir</th>}
                      <th className="p-4">Tipe Aset</th>
                      <th className="p-4">Nama Aset</th>
                      <th className="p-4">Nilai Estimasi</th>
                      <th className="p-4">Status</th>
                      <th className="p-4">Sertifikat &amp; Aksi</th>
                      {isReviewer && <th className="p-4 text-right">Review</th>}
                    </>
                  )}
                  {activeTab === 'keuangan' && (
                    <>
                      {role !== 'NAZHIR' && <th className="p-4">Nazhir</th>}
                      <th className="p-4">Periode</th>
                      <th className="p-4">Penerimaan</th>
                      <th className="p-4">Penyaluran</th>
                      <th className="p-4">Status</th>
                      <th className="p-4">Dokumen</th>
                      {isReviewer && <th className="p-4 text-right">Review</th>}
                    </>
                  )}
                  {activeTab === 'dampak' && (
                    <>
                      {role !== 'NAZHIR' && <th className="p-4">Nazhir</th>}
                      <th className="p-4">Nama Program</th>
                      <th className="p-4">Penerima Manfaat</th>
                      <th className="p-4">Sektor</th>
                      <th className="p-4">Deskripsi Dampak</th>
                    </>
                  )}
                  {activeTab === 'nazhir' && (
                    <>
                      <th className="p-4">Nama Lembaga</th>
                      <th className="p-4">No. Reg BWI</th>
                      <th className="p-4">Alamat &amp; Telepon</th>
                      <th className="p-4">Status</th>
                      {isReviewer && <th className="p-4 text-right">Aksi</th>}
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/50">
                {filteredData.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-900/10 transition-colors">
                    {/* Nazhir Columns */}
                    {activeTab === 'nazhir' && (
                      <>
                        <td className="p-4 text-slate-100 font-bold">{item.nama_lembaga}</td>
                        <td className="p-4 text-slate-300 font-mono text-xs">{item.no_reg_bwi}</td>
                        <td className="p-4 text-slate-400 text-xs">
                          <div>{item.alamat}</div>
                          {item.telepon && <div className="text-slate-500 mt-0.5">📞 {item.telepon}</div>}
                        </td>
                        <td className="p-4">{getStatusBadge(item.status_verifikasi)}</td>
                        {isReviewer && (
                          <td className="p-4 text-right space-x-2">
                            {item.status_verifikasi === 'PENDING' ? (
                              <>
                                <button
                                  onClick={() => handleVerifyNazhir(item.id, 'VERIFIED')}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Setujui
                                </button>
                                <button
                                  onClick={() => handleVerifyNazhir(item.id, 'REJECTED')}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Tolak
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-600 text-xs italic">Telah diverifikasi</span>
                            )}
                          </td>
                        )}
                      </>
                    )}

                    {/* Aset Columns */}
                    {activeTab === 'aset' && (
                      <>
                        {role !== 'NAZHIR' && <td className="p-4 text-slate-300 font-semibold">{item.nama_lembaga}</td>}
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-300">
                            {item.tipe_aset}
                          </span>
                        </td>
                        <td className="p-4 text-slate-100 font-medium">
                          <div>{item.nama_aset}</div>
                          {item.alamat_aset && <div className="text-xs text-slate-500 mt-0.5">{item.alamat_aset}</div>}
                        </td>
                        <td className="p-4 text-slate-200 font-semibold">{formatRupiah(item.nilai_estimasi)}</td>
                        <td className="p-4">
                          <div className="flex flex-col gap-1 items-start">
                            {getStatusBadge(item.status_approval)}
                            {item.catatan_revisi && (
                              <span className="text-xs text-rose-400 max-w-xs italic leading-tight mt-1">Revisi: {item.catatan_revisi}</span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="flex flex-col gap-2 items-start">
                            {item.url_sertifikat ? (
                              <a
                                href={item.url_sertifikat}
                                target="_blank"
                                rel="noreferrer"
                                className="text-emerald-400 hover:text-emerald-300 font-semibold inline-flex items-center gap-1 text-xs"
                              >
                                📂 Lihat Sertifikat
                              </a>
                            ) : (
                              <span className="text-slate-600 text-xs italic">Tidak ada</span>
                            )}
                            {isVerifiedNazhir && (item.status_approval === 'DRAFT' || item.status_approval === 'REJECTED') && (
                              <div className="flex gap-2">
                                <button
                                  onClick={() => openEditAsetModal(item)}
                                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-semibold cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  onClick={() => handleSubmitAset(item.id)}
                                  className="px-2 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Ajukan
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                        {isReviewer && (
                          <td className="p-4 text-right space-x-2">
                            {item.status_approval === 'SUBMITTED' ? (
                              <>
                                <button
                                  onClick={() => handleApprove(item.id, 'aset', 'APPROVED')}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={() => {
                                    setRejectReason('');
                                    setRejectTarget({ id: item.id, type: 'aset', label: item.nama_aset });
                                  }}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-600 text-xs italic">Selesai diperiksa</span>
                            )}
                          </td>
                        )}
                      </>
                    )}

                    {/* Keuangan Columns */}
                    {activeTab === 'keuangan' && (
                      <>
                        {role !== 'NAZHIR' && <td className="p-4 text-slate-300 font-semibold">{item.nama_lembaga}</td>}
                        <td className="p-4 text-slate-200 font-semibold">Bulan {item.periode_bulan} / {item.periode_tahun}</td>
                        <td className="p-4 text-emerald-400 font-semibold">{formatRupiah(item.total_penerimaan)}</td>
                        <td className="p-4 text-amber-400 font-semibold">{formatRupiah(item.total_penyaluran)}</td>
                        <td className="p-4">
                          <div className="flex flex-col gap-1 items-start">
                            {getStatusBadge(item.status_approval)}
                            {item.catatan_revisi && (
                              <span className="text-xs text-rose-400 max-w-xs italic leading-tight mt-1">Revisi: {item.catatan_revisi}</span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="flex flex-col gap-2 items-start">
                            <a
                              href={item.url_dokumen_pdf}
                              target="_blank"
                              rel="noreferrer"
                              className="text-emerald-400 hover:text-emerald-300 font-semibold inline-flex items-center gap-1 text-xs"
                            >
                              📄 Dokumen Laporan
                            </a>
                            {isVerifiedNazhir && item.status_approval === 'REJECTED' && (
                              <button
                                onClick={() => openResubmitKeuanganModal(item)}
                                className="px-2 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-xs font-semibold cursor-pointer"
                              >
                                Kirim Ulang
                              </button>
                            )}
                          </div>
                        </td>
                        {isReviewer && (
                          <td className="p-4 text-right space-x-2">
                            {item.status_approval === 'SUBMITTED' ? (
                              <>
                                <button
                                  onClick={() => handleApprove(item.id, 'keuangan', 'APPROVED')}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={() => {
                                    setRejectReason('');
                                    setRejectTarget({
                                      id: item.id,
                                      type: 'keuangan',
                                      label: `Laporan Bulan ${item.periode_bulan}/${item.periode_tahun}`,
                                    });
                                  }}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-600 text-xs italic">Selesai diperiksa</span>
                            )}
                          </td>
                        )}
                      </>
                    )}

                    {/* Dampak Columns */}
                    {activeTab === 'dampak' && (
                      <>
                        {role !== 'NAZHIR' && <td className="p-4 text-slate-300 font-semibold">{item.nama_lembaga}</td>}
                        <td className="p-4 text-slate-100 font-bold">{item.nama_program}</td>
                        <td className="p-4 text-slate-200 font-medium">{Number(item.jumlah_penerima ?? 0).toLocaleString('id-ID')} jiwa</td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold uppercase">
                            {item.sektor_dampak}
                          </span>
                        </td>
                        <td className="p-4 text-slate-400 text-xs leading-relaxed max-w-xs">{item.deskripsi_dampak}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Tolak Pengajuan (inline replacement for window.prompt) */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h4 className="text-lg font-bold text-white">Tolak Pengajuan</h4>
            <p className="text-xs text-slate-400">
              Berikan catatan revisi untuk <strong className="text-slate-200">{rejectTarget.label}</strong> agar Nazhir dapat memperbaiki datanya.
            </p>
            <form onSubmit={handleConfirmReject} className="space-y-4">
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 text-sm h-24 resize-none focus:outline-none focus:border-rose-500"
                placeholder="Tuliskan alasan penolakan atau perbaikan yang diperlukan..."
                required
              />
              <div className="flex gap-3">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-sm cursor-pointer"
                >
                  Kirim Penolakan
                </button>
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-sm cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Tambah / Edit Aset */}
      {showModal === 'aset' && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl relative">
            <h4 className="text-lg font-bold text-white mb-6 uppercase tracking-wider">
              {editingAsetId ? 'Edit Aset Wakaf' : 'Registrasi Aset Wakaf Baru'}
            </h4>
            <form onSubmit={handleSaveAset} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Tipe Aset</label>
                <select
                  value={tipeAset}
                  onChange={(e: any) => setTipeAset(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="TANAH">TANAH</option>
                  <option value="BANGUNAN">BANGUNAN</option>
                  <option value="UANG">UANG</option>
                  <option value="SURAT_BERHARGA">SURAT BERHARGA</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nama Aset</label>
                <input
                  type="text"
                  value={namaAset}
                  onChange={(e) => setNamaAset(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 placeholder-slate-700 focus:outline-none focus:border-emerald-500"
                  placeholder="Contoh: Tanah Wakaf Masjid Jami"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nilai Estimasi Aset (IDR)</label>
                <input
                  type="number"
                  min="0"
                  value={nilaiEstimasi}
                  onChange={(e) => setNilaiEstimasi(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 placeholder-slate-700 focus:outline-none focus:border-emerald-500"
                  placeholder="Masukkan nominal angka saja"
                  required
                />
              </div>

              {(tipeAset === 'TANAH' || tipeAset === 'BANGUNAN') && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Luas Tanah (m²)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={luasTanah}
                      onChange={(e) => setLuasTanah(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 placeholder-slate-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Luas Bangunan (m²)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={luasBangunan}
                      onChange={(e) => setLuasBangunan(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 placeholder-slate-700 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Alamat Fisik Aset</label>
                <textarea
                  value={alamatAset}
                  onChange={(e) => setAlamatAset(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 placeholder-slate-700 h-20 resize-none"
                  placeholder="Tuliskan lokasi rinci aset wakaf..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  {editingAsetId ? 'Ganti File Sertifikat (Opsional)' : 'Upload File Sertifikat (PDF/Gambar)'}
                </label>
                <input
                  type="file"
                  onChange={(e) => setFileSertifikat(e.target.files ? e.target.files[0] : null)}
                  className="w-full text-slate-400 text-xs file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-slate-300 hover:file:bg-slate-700"
                  accept="application/pdf,image/*"
                />
              </div>

              <div className="flex gap-4 pt-4 border-t border-slate-800 mt-6">
                <button
                  type="submit"
                  disabled={loading || uploadProgress}
                  className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-lg text-sm shadow transition cursor-pointer"
                >
                  {loading ? 'Menyimpan...' : editingAsetId ? 'Simpan Perubahan' : 'Simpan Aset'}
                </button>
                <button
                  onClick={() => {
                    setShowModal(null);
                    resetAsetForm();
                  }}
                  type="button"
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-sm transition cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Kirim Laporan Keuangan */}
      {showModal === 'keuangan' && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-md w-full shadow-2xl">
            <h4 className="text-lg font-bold text-white mb-6 uppercase tracking-wider">Kirim Laporan Keuangan Berkala</h4>
            <form onSubmit={handleSendLaporan} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Periode Bulan</label>
                  <select
                    value={periodeBulan}
                    onChange={(e) => setPeriodeBulan(parseInt(e.target.value, 10))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 focus:outline-none"
                  >
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>Bulan {i + 1}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Tahun</label>
                  <input
                    type="number"
                    min="2020"
                    max="2100"
                    value={periodeTahun}
                    onChange={(e) => setPeriodeTahun(parseInt(e.target.value, 10))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Total Penerimaan Bulan Ini (IDR)</label>
                <input
                  type="number"
                  min="0"
                  value={totalPenerimaan}
                  onChange={(e) => setTotalPenerimaan(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200"
                  placeholder="Kas Masuk"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Total Penyaluran Bulan Ini (IDR)</label>
                <input
                  type="number"
                  min="0"
                  value={totalPenyaluran}
                  onChange={(e) => setTotalPenyaluran(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200"
                  placeholder="Kas Penyaluran / Pendayagunaan"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Upload Laporan Keuangan (Wajib PDF)</label>
                <input
                  type="file"
                  onChange={(e) => setFilePdf(e.target.files ? e.target.files[0] : null)}
                  className="w-full text-slate-400 text-xs file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-slate-300"
                  accept="application/pdf"
                  required
                />
              </div>

              <div className="flex gap-4 pt-4 border-t border-slate-800 mt-6">
                <button
                  type="submit"
                  disabled={loading || uploadProgress}
                  className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-lg text-sm shadow transition cursor-pointer"
                >
                  {loading ? 'Mengirim...' : 'Kirim Laporan'}
                </button>
                <button
                  onClick={() => setShowModal(null)}
                  type="button"
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-sm transition cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Laporkan Dampak */}
      {showModal === 'dampak' && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-md w-full shadow-2xl">
            <h4 className="text-lg font-bold text-white mb-6 uppercase tracking-wider">Laporkan Dampak Sosial Program</h4>
            <form onSubmit={handleSendDampak} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nama Program / Kegiatan</label>
                <input
                  type="text"
                  value={namaProgram}
                  onChange={(e) => setNamaProgram(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200"
                  placeholder="Contoh: Beasiswa Pendidikan Santri Wakaf"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Jumlah Penerima Manfaat</label>
                  <input
                    type="number"
                    min="0"
                    value={jumlahPenerima}
                    onChange={(e) => setJumlahPenerima(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200"
                    placeholder="Berapa Jiwa/Orang"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Sektor Dampak</label>
                  <select
                    value={sektorDampak}
                    onChange={(e: any) => setSektorDampak(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-slate-200"
                  >
                    <option value="PENDIDIKAN">PENDIDIKAN</option>
                    <option value="KESEHATAN">KESEHATAN</option>
                    <option value="EKONOMI">EKONOMI</option>
                    <option value="SOSIAL">SOSIAL</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Deskripsi Dampak Sosial</label>
                <textarea
                  value={deskripsiDampak}
                  onChange={(e) => setDeskripsiDampak(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2 text-slate-200 h-24 resize-none text-xs leading-relaxed"
                  placeholder="Tuliskan dampak nyata program secara naratif (misal: penyaluran alat medis, peningkatan taraf ekonomi masyarakat)..."
                  required
                />
              </div>

              <div className="flex gap-4 pt-4 border-t border-slate-800 mt-6">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-lg text-sm shadow transition cursor-pointer"
                >
                  {loading ? 'Mengirim...' : 'Kirim Dampak'}
                </button>
                <button
                  onClick={() => setShowModal(null)}
                  type="button"
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-sm transition cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
