// Client SDK: typed fetch wrapper matching the original tRPC-shaped interface
// used across React Islands without refactoring call patterns.

class ClientError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
    this.name = 'ClientError';
  }
}

async function request(url: string, body?: any): Promise<any> {
  const method = body !== undefined ? 'POST' : 'GET';
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as any;
  if (!response.ok) {
    throw new ClientError(data.error || 'Terjadi kesalahan sistem', data.code);
  }
  return data;
}

export const trpc = {
  auth: {
    login: {
      mutate: (input: any) => request('/api/auth/login', input),
    },
    logout: {
      mutate: () => request('/api/auth/logout', {}),
    },
    registerNazhir: {
      mutate: (input: any) => request('/api/auth/register', input),
    },
    getMe: {
      query: () => request('/api/auth/me'),
    },
  },
  public: {
    listNazhir: {
      query: (q?: string) => {
        const qs = q ? `?q=${encodeURIComponent(q)}` : '';
        return request(`/api/public/nazhir${qs}`);
      },
    },
    checkBwi: {
      query: (bwi: string) => request(`/api/public/nazhir/check?bwi=${encodeURIComponent(bwi)}`),
    },
  },
  nazhir: {
    getProfile: {
      query: () => request('/api/nazhir/profile'),
    },
    updateProfile: {
      mutate: (input: any) => request('/api/nazhir/profile', input),
    },
    listNazhir: {
      query: () => request('/api/nazhir/list'),
    },
    verifyNazhir: {
      mutate: (input: any) => request('/api/nazhir/verify', input),
    },
  },
  aset: {
    createAset: {
      mutate: (input: any) => request('/api/aset/create', input),
    },
    updateAset: {
      mutate: (input: any) => request('/api/aset/update', input),
    },
    submitAset: {
      mutate: (input: any) => request('/api/aset/submit', input),
    },
    getAsetList: {
      query: () => request('/api/aset/list'),
    },
    approveAset: {
      mutate: (input: any) => request('/api/aset/approve', input),
    },
  },
  keuangan: {
    submitLaporan: {
      mutate: (input: any) => request('/api/keuangan/submit', input),
    },
    getLaporanList: {
      query: () => request('/api/keuangan/list'),
    },
    approveLaporan: {
      mutate: (input: any) => request('/api/keuangan/approve', input),
    },
  },
  dampak: {
    submitDampak: {
      mutate: (input: any) => request('/api/dampak/submit', input),
    },
    getDampakList: {
      query: () => request('/api/dampak/list'),
    },
  },
  akuntansi: {
    createAkun: {
      mutate: (input: any) => request('/api/akuntansi/akun/create', input),
    },
    listAkun: {
      query: () => request('/api/akuntansi/akun/list'),
    },
    seedCoaStandar: {
      mutate: () => request('/api/akuntansi/akun/seed-coa', {}),
    },
    createTransaksi: {
      mutate: (input: any) => request('/api/akuntansi/transaksi/create', input),
    },
    listTransaksi: {
      query: (input?: { status?: string }) => {
        const query = input?.status ? `?status=${encodeURIComponent(input.status)}` : '';
        return request(`/api/akuntansi/transaksi/list${query}`);
      },
    },
    getTransaksiDetail: {
      query: (input: { id: string }) => request(`/api/akuntansi/transaksi/detail?id=${encodeURIComponent(input.id)}`),
    },
    reviewTransaksi: {
      mutate: (input: any) => request('/api/akuntansi/transaksi/review', input),
    },
    bukuBesar: {
      query: (input: { akunId: string }) => request(`/api/akuntansi/buku-besar?akunId=${encodeURIComponent(input.akunId)}`),
    },
    neracaSaldo: {
      query: () => request('/api/akuntansi/neraca-saldo'),
    },
    laporanPsak412: {
      query: (input?: { tahun?: number }) => {
        const query = input?.tahun ? `?tahun=${encodeURIComponent(String(input.tahun))}` : '';
        return request(`/api/akuntansi/laporan-psak412${query}`);
      },
    },
    createAsetTetap: {
      mutate: (input: any) => request('/api/akuntansi/aset-tetap/create', input),
    },
    listAsetTetap: {
      query: () => request('/api/akuntansi/aset-tetap/list'),
    },
    jalankanPenyusutan: {
      mutate: (input: any) => request('/api/akuntansi/aset-tetap/penyusutan', input),
    },
    listPenyusutanLog: {
      query: () => request('/api/akuntansi/aset-tetap/penyusutan-log'),
    },
    tutupBuku: {
      mutate: (input: any) => request('/api/akuntansi/tutup-buku', input),
    },
    listLockPeriod: {
      query: () => request('/api/akuntansi/lock-period'),
    },
    auditTrail: {
      query: () => request('/api/akuntansi/audit-trail'),
    },
  },
};
