// Maps a vendor name or a statement descriptor to a brand logo in
// /public/logos (open icon sets: Iconify "logos", Simple Icons, Arcticons,
// installed via npm and saved as static SVGs). For anything not in the set,
// faviconFor() uses the vendor's own site icon via the sender's email domain.
const RULES: [RegExp, string][] = [
  [/apple\s*music/i, "applemusic"],
  [/apple\s*tv/i, "appletv"],
  [/icloud/i, "icloud"],
  [/netflix|nflx/i, "netflix"],
  [/spotify/i, "spotify"],
  [/openai|chatgpt/i, "openai"],
  [/anthropic|claude/i, "anthropic"],
  [/adobe/i, "adobe"],
  [/canva/i, "canva"],
  [/notion/i, "notion"],
  [/google\s*play/i, "googleplay"],
  [/google\s*one/i, "googleone"],
  [/youtube\s*music/i, "youtubemusic"],
  [/youtube/i, "youtube"],
  [/apple|itunes/i, "apple"],
  [/medium/i, "medium"],
  [/udemy/i, "udemy"],
  [/coursera/i, "coursera"],
  [/codecademy/i, "codecademy"],
  [/duolingo/i, "duolingo"],
  [/jumia/i, "jumia"],
  [/showmax/i, "showmax"],
  [/dstv|multichoice|mltch/i, "dstv"],
  [/figma/i, "figma"],
  [/framer/i, "framer"],
  [/webflow/i, "webflow"],
  [/vercel/i, "vercel"],
  [/github/i, "github"],
  [/heroku/i, "heroku"],
  [/railway/i, "railway"],
  [/supabase/i, "supabase"],
  [/firebase/i, "firebase"],
  [/digitalocean/i, "digitalocean"],
  [/hostinger/i, "hostinger"],
  [/godaddy/i, "godaddy"],
  [/namecheap/i, "namecheap"],
  [/replit/i, "replit"],
  [/cursor/i, "cursor"],
  [/perplexity/i, "perplexity"],
  [/midjourney/i, "midjourney"],
  [/elevenlabs|eleven labs/i, "elevenlabs"],
  [/proton/i, "proton"],
  [/nordvpn/i, "nordvpn"],
  [/expressvpn/i, "expressvpn"],
  [/1password/i, "1password"],
  [/bitwarden/i, "bitwarden"],
  [/lastpass/i, "lastpass"],
  [/grammarly/i, "grammarly"],
  [/microsoft|msft|office\s*365/i, "microsoft"],
  [/prime\s*video/i, "primevideo"],
  [/amazon|amzn/i, "amazon"],
  [/dropbox/i, "dropbox"],
  [/linkedin/i, "linkedin"],
  [/zoom/i, "zoom"],
  [/slack/i, "slack"],
  [/discord/i, "discord"],
  [/twitch/i, "twitch"],
  [/\bkick\b/i, "kick"],
  [/patreon/i, "patreon"],
  [/substack/i, "substack"],
  [/telegram/i, "telegram"],
  [/tidal/i, "tidal"],
  [/deezer/i, "deezer"],
  [/audible/i, "audible"],
  [/\bhbo\b/i, "hbo"],
  [/\bmax\b/i, "max"],
  [/uber/i, "uber"],
  [/tinder/i, "tinder"],
  [/snapchat/i, "snapchat"],
  [/^x$|^x\s|twitter|x premium|x corp/i, "x"],
  [/gmail/i, "gmail"],
  [/gemini/i, "gemini"],
];

export function logoFor(...names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    for (const [re, key] of RULES) if (re.test(n)) return `/logos/${key}.svg`;
  }
  return null;
}

// Company site icon, used when no static logo matches.
export function faviconFor(domain?: string | null): string | null {
  if (!domain) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

const MAIL_HOSTS = /^(gmail|googlemail|yahoo|outlook|hotmail|icloud|proton|protonmail)\./i;

// "Cleva <hello@mail.getcleva.com>" -> "getcleva.com"
export function domainFromSender(from?: string | null): string | null {
  const m = (from || "").match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
  if (!m) return null;
  const host = m[1].toLowerCase();
  if (MAIL_HOSTS.test(host)) return null;
  const parts = host.split(".");
  const two = parts.slice(-2).join(".");
  // keep three labels for country second-levels like .com.ng / .co.uk
  return /^(com|co|org|net|gov)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join(".") : two;
}
