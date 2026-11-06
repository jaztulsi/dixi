// Addendum B1: per-app adapters. app or site → what kind it is, the key that puts the cursor in its main box,
// its search key, quirks. Read by the focus ladder (input.focusField) and the context snapshot. A fast path that
// verified OK is learned per site (input.js `learned`, saved to userData).
// ponytail: a plain table; add a row when a new app shows up in the activity log, not before.
export const ADAPTERS = [
  { site: 'gemini.google.com', kind: 'chat', box: /enter a prompt|ask gemini|prompt/i },
  { site: 'chatgpt.com', kind: 'chat', focus: 'shift+escape', box: /message|ask anything/i },
  { site: 'claude.ai', kind: 'chat', box: /write your prompt|reply|message/i },
  { site: 'perplexity.ai', kind: 'chat', box: /ask anything/i },
  { site: 'youtube.com', kind: 'media', focus: '/', search: '/' },
  { site: 'google.com', kind: 'browser', focus: '/', search: '/' },
  { site: 'github.com', kind: 'browser', focus: '/', search: '/' },
  { site: 'mail.google.com', kind: 'mail', search: '/', quirks: 'keyboard shortcuts must be on in Gmail settings for /' },
  { site: 'app.slack.com', kind: 'chat', search: 'cmd+k' },
  { site: 'notion.so', kind: 'editor', search: 'cmd+p' },
  { app: /^Slack$/, kind: 'chat', search: 'cmd+k' },
  { app: /^Notion$/, kind: 'editor', search: 'cmd+p' },
  { app: /^Finder$/, kind: 'files', search: 'cmd+f' },
  { app: /^(Safari|Google Chrome|Google Chrome Beta|Brave Browser|Microsoft Edge|Arc|Chromium|Vivaldi|Opera|Firefox)$/, kind: 'browser', focus: 'cmd+l' },
  { app: /^(Terminal|iTerm2|Warp|Ghostty)$/, kind: 'terminal' },
  { app: /^(Code|Visual Studio Code|Cursor|Xcode|Zed)$/, kind: 'editor', search: 'cmd+p', quirks: 'never type or press keys here (keysBlocked)' },
  { app: /^(Messages|WhatsApp|Discord|Telegram|Signal)$/, kind: 'chat' },
  { app: /^(Mail|Outlook)$/, kind: 'mail' },
  { app: /^(Music|Spotify|TV|Podcasts|QuickTime Player|IINA|VLC)$/, kind: 'media' },
  { app: /^(Notes|TextEdit|Pages|Microsoft Word|Obsidian)$/, kind: 'editor' },
];
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const siteMatch = (h, site) => h === site || h.endsWith(`.${site}`);
/** The adapter for the context in front ({ name, url }): the page's own row first, then the app's. */
export function adapterFor(ctx = {}) {
  const h = hostOf(ctx.url ?? '');
  return (h && ADAPTERS.find((a) => a.site && siteMatch(h, a.site))) || ADAPTERS.find((a) => a.app?.test(ctx.name ?? '')) || null;
}
/** The key that focuses a site's main box (focus ladder rung 4), or undefined. */
export const siteKey = (host) => ADAPTERS.find((a) => a.site && a.focus && siteMatch(host, a.site))?.focus;
export const appKind = (ctx) => adapterFor(ctx)?.kind ?? 'app';
/** Is the browser tab in front already on `url`'s site? ("paste this into Gemini" while on Gemini: no new tab.) */
export const sameSite = (a, b) => { const x = hostOf(a), y = hostOf(b); return Boolean(x && y) && (siteMatch(x, y) || siteMatch(y, x)); };
