import 'server-only';
import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import { isPublicIp } from './public-ip';
import { brandColor, logoCandidates, stylesheets, toLogo, MAX_LOGO_BYTES } from './proposal-pure';

/**
 * Reads a company's logo and main colour from its public website.
 *
 * The address is typed by a user, so the server must not be steered at internal
 * hosts: only http(s) on default ports and no literal IPs. The address check runs
 * inside the connection's own DNS lookup, on every redirect, so a name cannot
 * resolve to something else between the check and the request.
 */
const publicLookup: LookupFunction = (host, opts, cb) => {
  lookup(host, { all: true }, (err, list) => {
    if (err) return cb(err, '', 0);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) return cb(new Error('address not allowed'), '', 0);
    if (opts.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
};

async function get(url: URL, max: number, signal: AbortSignal, hops = 4): Promise<{ body: Buffer; url: string }> {
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  if (!web || url.port || url.username || isIP(url.hostname.replace(/^\[|\]$/g, ''))) throw new Error('address not allowed');
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    (url.protocol === 'https:' ? https : http).get(url, {
      lookup: publicLookup, signal, agent: false,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; BrandPreview/1.0)', accept: '*/*', 'accept-encoding': 'identity' },
    }, resolve).on('error', reject);
  });
  const status = res.statusCode || 0;
  if (status >= 300 && status < 400 && res.headers.location) {
    res.destroy();
    if (!hops) throw new Error('too many redirects');
    return get(new URL(res.headers.location, url), max, signal, hops - 1);
  }
  if (status !== 200) { res.destroy(); throw new Error(`status ${status}`); }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of res as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > max) { res.destroy(); throw new Error('too large'); }
    chunks.push(c);
  }
  return { body: Buffer.concat(chunks), url: url.href };
}

export async function fetchBrand(website: string): Promise<{ logo: string | null; color: string | null }> {
  const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  const signal = AbortSignal.timeout(12_000);
  // Plenty of smaller company sites still have no working https.
  const page = await get(url, 2_000_000, signal).catch((e) => {
    if (url.protocol !== 'https:' || signal.aborted) throw e;
    return get(new URL(url.href.replace(/^https:/, 'http:')), 2_000_000, signal);
  });
  const html = page.body.toString('utf8');
  const quiet = (u: string, max: number) => get(new URL(u), max, signal).then((r) => r.body, () => null);
  const [css, logos] = await Promise.all([
    Promise.all(stylesheets(html, page.url).slice(0, 3).map((u) => quiet(u, 1_000_000))),
    Promise.all(logoCandidates(html, page.url).slice(0, 4).map((u) => quiet(u, MAX_LOGO_BYTES))),
  ]);
  return {
    logo: logos.map((b) => b && toLogo(new Uint8Array(b))).find(Boolean) || null,
    color: brandColor(html, css.map((b) => b?.toString('utf8') ?? '').join('\n')),
  };
}
