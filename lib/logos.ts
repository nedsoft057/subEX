// Maps a vendor name or a card statement descriptor to a brand logo in
// /public/logos. Logos come from open icon sets (Iconify "logos",
// Simple Icons, Arcticons), installed via npm and saved as static SVGs.
const RULES: [RegExp, string][] = [
  [/apple\s*music/i, "applemusic"],
  [/icloud/i, "icloud"],
  [/netflix|nflx/i, "netflix"],
  [/spotify/i, "spotify"],
  [/openai|chatgpt/i, "openai"],
  [/adobe/i, "adobe"],
  [/canva/i, "canva"],
  [/notion/i, "notion"],
  [/apple|itunes/i, "apple"],
  [/medium/i, "medium"],
  [/udemy/i, "udemy"],
  [/jumia/i, "jumia"],
  [/showmax/i, "showmax"],
  [/dstv|multichoice/i, "dstv"],
  [/figma/i, "figma"],
  [/youtube/i, "youtube"],
  [/proton/i, "proton"],
  [/namecheap/i, "namecheap"],
  [/grammarly/i, "grammarly"],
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
