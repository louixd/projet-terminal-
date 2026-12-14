declare const Deno: {
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

// Headlines and the economic calendar of the week, read from free public feeds that browsers cannot fetch
// themselves (no CORS). Only the title, source, time and link of each article are returned, never its text.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

const FEEDS = [
  { source: 'Cointelegraph', topic: 'crypto', url: 'https://cointelegraph.com/rss' },
  { source: 'Decrypt', topic: 'crypto', url: 'https://decrypt.co/feed' },
  { source: 'MarketWatch', topic: 'markets', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  { source: 'Investing.com', topic: 'markets', url: 'https://www.investing.com/rss/news.rss' }
];
const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const NEWS_TTL = 5 * 60_000;
// The calendar provider asks clients not to call it often: it is read at most every 30 minutes.
const CALENDAR_TTL = 30 * 60_000;

type Article = { title: string; link: string; source: string; topic: string; time: number };
type CalendarEvent = { title: string; country: string; time: number; impact: string; forecast: string; previous: string };

let newsCache: { at: number; items: Article[] } | null = null;
let calendarCache: { at: number; items: CalendarEvent[] } | null = null;

const decode = (text: string) => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

const tag = (block: string, name: string) => {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return match ? decode(match[1]) : '';
};

// Investing.com writes "2026-12-14 13:48:18" without a time zone: it is UTC.
const parseTime = (text: string) => {
  const value = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
};

async function readFeed(feed: typeof FEEDS[number]): Promise<Article[]> {
  const response = await fetch(feed.url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradioNews/1.0)' }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) return [];
  const xml = await response.text();
  const items: Article[] = [];
  for (const block of xml.split(/<item[\s>]/i).slice(1, 41)) {
    const title = tag(block, 'title');
    const link = tag(block, 'link').split('?utm_')[0];
    const time = parseTime(tag(block, 'pubDate'));
    // Investing.com also publishes a stream of automatic insider-trading notices: they are left out.
    if (link.includes('/insider-trading-news/')) continue;
    if (title && /^https:\/\//.test(link) && time > 0) items.push({ title: title.slice(0, 220), link, source: feed.source, topic: feed.topic, time });
  }
  return items;
}

async function loadNews(): Promise<Article[]> {
  if (newsCache && Date.now() - newsCache.at < NEWS_TTL) return newsCache.items;
  const lists = await Promise.all(FEEDS.map((feed) => readFeed(feed).catch(() => [])));
  const items = lists.flat().sort((a, b) => b.time - a.time).slice(0, 80);
  if (items.length > 0) newsCache = { at: Date.now(), items };
  return items.length > 0 ? items : newsCache?.items ?? [];
}

async function loadCalendar(): Promise<CalendarEvent[]> {
  if (calendarCache && Date.now() - calendarCache.at < CALENDAR_TTL) return calendarCache.items;
  try {
    const response = await fetch(CALENDAR_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradioNews/1.0)' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return calendarCache?.items ?? [];
    const rows = await response.json();
    const items: CalendarEvent[] = (Array.isArray(rows) ? rows : [])
      .map((row) => ({
        title: String(row.title ?? '').slice(0, 120),
        country: String(row.country ?? '').slice(0, 8),
        time: Date.parse(row.date),
        impact: String(row.impact ?? ''),
        forecast: String(row.forecast ?? '').slice(0, 20),
        previous: String(row.previous ?? '').slice(0, 20)
      }))
      .filter((row) => row.title && Number.isFinite(row.time))
      .sort((a, b) => a.time - b.time);
    calendarCache = { at: Date.now(), items };
    return items;
  } catch {
    return calendarCache?.items ?? [];
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const [news, calendar] = await Promise.all([loadNews(), loadCalendar()]);
  return new Response(JSON.stringify({ news, calendar, updated: Date.now() }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' }
  });
});
