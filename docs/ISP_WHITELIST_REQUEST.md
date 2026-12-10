# Permohonan Normalisasi / Whitelist Domain nazhir.id

Kepada Tim Internet Baik / Trust & Safety ISP,

Mohon dilakukan normalisasi akses domain berikut:

- https://nazhir.id
- https://www.nazhir.id

Domain ini adalah situs resmi **Dashboard Wakaf Nasional Asosiasi Nazhir Indonesia (ANI)** untuk mendukung digitalisasi tata kelola wakaf, pelaporan aset wakaf, akuntansi PSAK 412, dan laporan dampak sosial lembaga Nazhir.

Saat ini beberapa pengguna melaporkan akses melalui jaringan seluler/ISP tertentu ter-redirect ke halaman filtering ISP, sehingga HTTPS gagal dengan pesan sertifikat seperti:

- `NET::ERR_CERT_COMMON_NAME_INVALID`
- sertifikat yang tampil bukan `nazhir.id`, melainkan domain filtering ISP.

Mohon domain ini dikategorikan sebagai:

- Education
- Organization / Nonprofit
- Religious / Islamic social finance
- Productivity / SaaS

Bukti teknis dari jaringan global:

```txt
DNS: nazhir.id dan www.nazhir.id mengarah ke Cloudflare
TLS issuer: Google Trust Services
Subject/SAN: nazhir.id, www.nazhir.id
HTTP status: 200
```

Halaman reputasi tersedia:

- https://nazhir.id/about
- https://nazhir.id/contact
- https://nazhir.id/privacy-policy/
- https://nazhir.id/terms
- https://nazhir.id/robots.txt
- https://nazhir.id/sitemap.xml
- https://nazhir.id/.well-known/security.txt

Kontak pengelola:

Asosiasi Nazhir Indonesia (ANI)  
Email: asosiasinazhir@gmail.com

Terima kasih.

---

## Diagnostic Addendum (2026-12-10)

Pemeriksaan komparatif otomatis pada **2026-12-10** menggunakan `node scripts/verify-doh-vs-isp.mjs --json` memastikan bahwa domain produksi `nazhir.id` beroperasi normal pada infrastruktur Cloudflare, sedangkan kegagalan TLS di jaringan lokal dipicu murni oleh DNS filtering ISP (Indosat Ooredoo Hutchison / IOH):

| Jalur Resolusi | Alamat IP | Sertifikat TLS (`SNI: nazhir.id`) | Status HTTPS &amp; Konten |
| :--- | :--- | :--- | :--- |
| **DNS ISP Lokal (IOH)** | `114.7.173.245`, `114.7.173.246` | **GAGAL (`ERR_TLS_CERT_ALTNAME_INVALID`)** — `CN=*.ioh.co.id`, `SAN: DNS:*.ioh.co.id, DNS:ioh.co.id`, penerbit `GlobalSign GCC R3 DV TLS CA 2020` | Intersep halaman filtering IOH |
| **Cloudflare DoH (`cloudflare-dns.com`)** | `104.21.68.210`, `172.67.198.168` | **VALID (`authorized: true`)** — `CN=nazhir.id`, `SAN: DNS:nazhir.id, DNS:*.nazhir.id`, penerbit `Google Trust Services` (`WE1`) | **`HTTP 200 OK`** (`server: cloudflare`), melayani halaman utama `nazhir.id` lengkap dengan standar audit **`waqf-governance-anchor-v1`** &amp; referensi SROI **`1 : 4,11`** |

**Tindak Lanjut yang Dimohonkan:**  
Menghapus `nazhir.id` dan `www.nazhir.id` dari daftar blokir DNS filtering jaringan **Indosat Ooredoo Hutchison (`*.ioh.co.id`)** serta melakukan sinkronisasi ulang cache resolver ISP, karena asal layanan tidak mengalami gangguan sertifikat SSL maupun ketersediaan host.

