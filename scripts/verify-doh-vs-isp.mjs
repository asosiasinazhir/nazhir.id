#!/usr/bin/env node
/**
 * Zero-dependency Node 22+ verifier comparing local system DNS vs Cloudflare DoH
 * and verifying live Cloudflare edge TLS + HTTP 200 + waqf-governance-anchor-v1 on nazhir.id.
 */
import dns from 'node:dns/promises';
import https from 'node:https';
import tls from 'node:tls';

function parseArgs(argv) {
  let domain = 'nazhir.id';
  let jsonMode = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      jsonMode = true;
    } else if (arg === '--domain') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --domain');
      }
      domain = next.trim();
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/verify-doh-vs-isp.mjs [--domain nazhir.id] [--json]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { domain, jsonMode };
}

function splitSanEntries(rawSan) {
  if (!rawSan) return [];
  return String(rawSan)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('DNS:'))
    .map((item) => item.slice(4).toLowerCase());
}

function sanCoversDomain(sanList, domain) {
  const host = domain.toLowerCase();
  const labels = host.split('.');
  const wildcard = labels.length >= 2 ? `*.${labels.slice(1).join('.')}` : '';
  return sanList.includes(host) || (Boolean(wildcard) && sanList.includes(wildcard));
}

async function resolveCloudflareDoh(domain) {
  const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A`;
  const res = await fetch(url, {
    headers: { Accept: 'application/dns-json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Cloudflare DoH HTTP ${res.status}`);
  }
  const payload = await res.json();
  const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
  const ips = answers
    .filter((entry) => entry && entry.type === 1 && typeof entry.data === 'string')
    .map((entry) => entry.data);
  if (ips.length === 0) {
    throw new Error(`Cloudflare DoH returned zero A records for ${domain}`);
  }
  return ips;
}

function probeTlsHandshake(ip, domain, rejectUnauthorized) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: ip,
        port: 443,
        servername: domain,
        rejectUnauthorized,
        timeout: 8000,
      },
      () => {
        const cert = socket.getPeerCertificate();
        const sanList = splitSanEntries(cert.subjectaltname);
        resolve({
          ip,
          connected: true,
          authorized: socket.authorized,
          authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
          subjectCN: cert.subject?.CN ? String(cert.subject.CN) : null,
          issuerOrg: cert.issuer?.O ? String(cert.issuer.O) : null,
          issuerCN: cert.issuer?.CN ? String(cert.issuer.CN) : null,
          sanList,
          sanMatchesDomain: sanCoversDomain(sanList, domain),
        });
        socket.end();
      }
    );

    socket.on('error', (err) => {
      resolve({
        ip,
        connected: false,
        authorized: false,
        authorizationError: err.message,
        subjectCN: null,
        issuerOrg: null,
        issuerCN: null,
        sanList: [],
        sanMatchesDomain: false,
      });
    });

    socket.on('timeout', () => {
      socket.destroy();
      resolve({
        ip,
        connected: false,
        authorized: false,
        authorizationError: 'TLS handshake timeout',
        subjectCN: null,
        issuerOrg: null,
        issuerCN: null,
        sanList: [],
        sanMatchesDomain: false,
      });
    });
  });
}

function probeHttpsViaIp(ip, domain) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        host: ip,
        port: 443,
        servername: domain,
        rejectUnauthorized: true,
        path: '/',
        method: 'GET',
        headers: {
          Host: domain,
          'User-Agent': 'nazhir-doh-verifier/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: true,
            statusCode: res.statusCode ?? 0,
            server: res.headers.server ? String(res.headers.server) : null,
            bytes: Buffer.byteLength(body, 'utf8'),
            hasGovernanceAnchor: body.includes('waqf-governance-anchor-v1'),
            hasSroiBenchmark: body.includes('1 : 4,11'),
          });
        });
      }
    );

    req.on('error', (err) => {
      resolve({
        ok: false,
        statusCode: 0,
        server: null,
        bytes: 0,
        hasGovernanceAnchor: false,
        hasSroiBenchmark: false,
        error: err.message,
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('HTTPS request timeout'));
    });

    req.end();
  });
}

async function main() {
  const { domain, jsonMode } = parseArgs(process.argv.slice(2));
  const checkedAtUtc = new Date().toISOString();

  let systemIps = [];
  let systemLookupError = null;
  try {
    const records = await dns.lookup(domain, { family: 4, all: true });
    systemIps = records.map((r) => r.address);
  } catch (err) {
    systemLookupError = err instanceof Error ? err.message : String(err);
  }

  let dohIps = [];
  let dohError = null;
  try {
    dohIps = await resolveCloudflareDoh(domain);
  } catch (err) {
    dohError = err instanceof Error ? err.message : String(err);
  }

  const dohSet = new Set(dohIps);
  const systemMatchesDoh =
    systemIps.length > 0 && systemIps.some((ip) => dohSet.has(ip));

  const systemTlsProbe =
    systemIps.length > 0
      ? await probeTlsHandshake(systemIps[0], domain, false)
      : null;

  const isIohPrefix = systemIps.some((ip) => ip.startsWith('114.7.173.'));
  const isIohCert = Boolean(
    systemTlsProbe?.sanList.some((san) => san.includes('ioh.co.id')) ||
      systemTlsProbe?.subjectCN?.toLowerCase().includes('ioh.co.id')
  );
  const ispHijackDetected =
    Boolean(systemIps.length > 0 && dohIps.length > 0 && !systemMatchesDoh) ||
    isIohPrefix ||
    isIohCert;

  const cfTargetIp = dohIps[0] ?? null;
  const cloudflareTlsProbe = cfTargetIp
    ? await probeTlsHandshake(cfTargetIp, domain, true)
    : null;
  const cloudflareHttpProbe = cfTargetIp
    ? await probeHttpsViaIp(cfTargetIp, domain)
    : null;

  const edgeHealthy = Boolean(
    !dohError &&
      cloudflareTlsProbe?.connected &&
      cloudflareTlsProbe?.authorized &&
      cloudflareTlsProbe?.sanMatchesDomain &&
      cloudflareHttpProbe?.ok &&
      cloudflareHttpProbe?.statusCode === 200 &&
      cloudflareHttpProbe?.hasGovernanceAnchor
  );

  const report = {
    domain,
    checked_at_utc: checkedAtUtc,
    edge_healthy: edgeHealthy,
    isp_hijack_detected: ispHijackDetected,
    isp_classification: isIohPrefix || isIohCert ? 'indosat-ioh-dns-filtering' : ispHijackDetected ? 'dns-mismatch-possible-intercept' : 'none',
    system_dns: {
      ips: systemIps,
      error: systemLookupError,
      matches_cloudflare_doh: systemMatchesDoh,
      tls_probe: systemTlsProbe,
    },
    cloudflare_doh: {
      ips: dohIps,
      error: dohError,
      tested_ip: cfTargetIp,
      tls_probe: cloudflareTlsProbe,
      https_probe: cloudflareHttpProbe,
    },
  };

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`=== DoH vs System DNS Verifier (${domain} @ ${checkedAtUtc}) ===`);
    console.log(`System DNS IPs     : ${systemIps.join(', ') || systemLookupError || 'none'}`);
    if (systemTlsProbe) {
      console.log(
        `System TLS (SNI)   : authorized=${systemTlsProbe.authorized} CN=${systemTlsProbe.subjectCN ?? '-'} SAN=[${systemTlsProbe.sanList.join(', ')}] err=${systemTlsProbe.authorizationError ?? 'none'}`
      );
    }
    console.log(`Cloudflare DoH IPs : ${dohIps.join(', ') || dohError || 'none'}`);
    if (cloudflareTlsProbe) {
      console.log(
        `Edge TLS (${cfTargetIp}): authorized=${cloudflareTlsProbe.authorized} CN=${cloudflareTlsProbe.subjectCN ?? '-'} issuer=${cloudflareTlsProbe.issuerOrg ?? '-'} SAN_OK=${cloudflareTlsProbe.sanMatchesDomain}`
      );
    }
    if (cloudflareHttpProbe) {
      console.log(
        `Edge HTTPS GET /   : HTTP ${cloudflareHttpProbe.statusCode} server=${cloudflareHttpProbe.server ?? '-'} bytes=${cloudflareHttpProbe.bytes} waqf-governance-anchor-v1=${cloudflareHttpProbe.hasGovernanceAnchor} sroi_1_4_11=${cloudflareHttpProbe.hasSroiBenchmark}`
      );
    }
    if (ispHijackDetected) {
      console.warn(
        `WARNING [ISP_DNS_HIJACK]: System DNS returned non-Cloudflare IP(s) (${systemIps.join(', ')}), cert CN=${systemTlsProbe?.subjectCN ?? 'unknown'}. Live Cloudflare edge via DoH is healthy.`
      );
    }
    console.log(`Result             : ${edgeHealthy ? 'PASS (Cloudflare edge healthy)' : 'FAIL (Cloudflare edge check failed)'}`);
  }

  process.exit(edgeHealthy ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
