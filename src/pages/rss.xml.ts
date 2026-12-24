import { posts } from '../lib/posts';
const site = 'https://banapp.github.io';
const escapeXml = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c] ?? c));
export function GET() {
  const items = posts.map(p => `<item><title>${escapeXml(p.title)}</title><link>${site}/notes/${p.slug}/</link><guid>${site}/notes/${p.slug}/</guid><description>${escapeXml(p.description)}</description><pubDate>${new Date(p.date + 'T00:00:00Z').toUTCString()}</pubDate></item>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Beyond the Register</title><link>${site}</link><description>Engineering notes on silicon, architecture, and embedded systems.</description>${items}</channel></rss>`, {headers: {'Content-Type':'application/rss+xml; charset=utf-8'}});
}
