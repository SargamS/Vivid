import type { Tokens } from './tokens.js';

type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i]! - v) * t) as RGB);
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** Nudge a colour toward black or white until it is legible on bg. */
export function legible(c: string, bg: string, min = 4.5) {
  const to = contrast('#ffffff', bg) > contrast('#000000', bg) ? '#ffffff' : '#000000';
  let out = c;
  for (let t = 0.1; contrast(out, bg) < min && t <= 1.001; t += 0.1) out = mix(c, to, t);
  return out;
}

type Anim = Tokens['effects']['animation'];
/** slug, name, background, surface, text, accent, second accent, animation */
type Spec = [string, string, string, string, string, string, string, Anim?];
interface Category { slug: string; name: string; font: Tokens['typography']['fontFamily']; mono: Tokens['typography']['monoFamily']; radius: number; glow: number; specs: Spec[] }

export const CATEGORIES: Category[] = [
  { slug: 'cosmos-neon', name: 'Cosmos & Neon', font: 'Space Grotesk', mono: 'JetBrains Mono', radius: 12, glow: 16, specs: [
    ['nebula-drift', 'Nebula Drift', '#0b0820', '#171232', '#ece9ff', '#a66bff', '#33e1ed', 'stars'],
    ['pulsar', 'Pulsar', '#050b18', '#0e1a30', '#e3f1ff', '#2ee6ff', '#ff4fd8', 'stars'],
    ['aurora-veil', 'Aurora Veil', '#04141a', '#0b242c', '#e2fbf4', '#4dffb4', '#7aa2ff', 'aurora'],
    ['solar-flare', 'Solar Flare', '#160a12', '#26121f', '#fff0e8', '#ff7a2f', '#ff3d81', 'particles'],
    ['event-horizon', 'Event Horizon', '#030308', '#0d0d18', '#e8e8f4', '#ff9d3c', '#6c5cff', 'stars'],
    ['ultraviolet', 'Ultraviolet', '#12031f', '#210a36', '#f5eaff', '#d64bff', '#4bffea', 'gradient-shift'],
  ] },
  { slug: 'retro-playful', name: 'Retro & Playful', font: 'Nunito', mono: 'Space Mono', radius: 6, glow: 0, specs: [
    ['cassette', 'Cassette', '#2b2140', '#3a2e56', '#fdf1d6', '#ff8a5b', '#5ed3c6'],
    ['bubblegum-arcade', 'Bubblegum Arcade', '#fff0f6', '#ffffff', '#3b1230', '#e0348b', '#2a7de1'],
    ['amber-terminal', 'Amber Terminal', '#140d02', '#201606', '#ffcf70', '#ffb000', '#ff7b00', 'scanlines'],
    ['green-phosphor', 'Green Phosphor', '#031006', '#08190c', '#b8ffc4', '#33ff66', '#a7ff4f', 'scanlines'],
    ['diner-booth', 'Diner Booth', '#fdf6e3', '#fffdf5', '#2c2a4a', '#d7263d', '#1b998b'],
    ['crayon-box', 'Crayon Box', '#fffbea', '#ffffff', '#1f2a44', '#3454d1', '#f45d01'],
  ] },
  { slug: 'city-architecture', name: 'City & Architecture', font: 'IBM Plex Sans', mono: 'IBM Plex Mono', radius: 4, glow: 4, specs: [
    ['midnight-metro', 'Midnight Metro', '#10141c', '#1a202b', '#e6ebf2', '#ffc53d', '#4da3ff'],
    ['blueprint', 'Blueprint', '#0a2a52', '#10376a', '#eaf3ff', '#7fd1ff', '#ffffff'],
    ['brutalist', 'Brutalist', '#d9d7d2', '#eceae6', '#17171a', '#c2410c', '#1f4e79'],
    ['rainy-boulevard', 'Rainy Boulevard', '#141b24', '#1e2833', '#dbe7f0', '#6fc3df', '#f2a65a', 'rain'],
    ['terracotta-rooftops', 'Terracotta Rooftops', '#f7ede2', '#fff8f0', '#3d2117', '#b4532a', '#2f6f6a'],
    ['glass-tower', 'Glass Tower', '#eef4f8', '#ffffff', '#132433', '#0b7285', '#5f3dc4'],
  ] },
  { slug: 'nature-earth', name: 'Nature & Earth', font: 'Lora', mono: 'Source Code Pro', radius: 10, glow: 0, specs: [
    ['deep-forest', 'Deep Forest', '#0e1a12', '#17271c', '#e4f0e2', '#7bc96f', '#d9b26f'],
    ['tidepool', 'Tidepool', '#062029', '#0d303b', '#def4f6', '#36c9c6', '#ff8c69'],
    ['desert-dune', 'Desert Dune', '#f5e9d3', '#fdf5e4', '#3f2d17', '#b5651d', '#6b7f3a'],
    ['first-snow', 'First Snow', '#f4f8fb', '#ffffff', '#1c2b3a', '#2b6cb0', '#4a8f8b', 'snow'],
    ['volcanic-soil', 'Volcanic Soil', '#17100e', '#241a16', '#f3e5dc', '#e8603c', '#c9a227'],
    ['meadow-morning', 'Meadow Morning', '#f3f8ea', '#fcfff6', '#22321a', '#3f7d20', '#c77d0a'],
  ] },
  { slug: 'minimal-professional', name: 'Minimal & Professional', font: 'Inter', mono: 'ui-monospace', radius: 6, glow: 0, specs: [
    ['paper', 'Paper', '#fafaf8', '#ffffff', '#1c1c1e', '#2563eb', '#475569'],
    ['slate', 'Slate', '#0f172a', '#1e293b', '#e2e8f0', '#60a5fa', '#94a3b8'],
    ['ledger', 'Ledger', '#f6f7f4', '#ffffff', '#1f2a24', '#166534', '#854d0e'],
    ['graphite', 'Graphite', '#18181b', '#27272a', '#e4e4e7', '#a5b4fc', '#5eead4'],
    ['linen-office', 'Linen Office', '#f7f4ef', '#fffdf9', '#2a2622', '#7c4a21', '#3b6072'],
    ['high-contrast', 'High Contrast', '#000000', '#0a0a0a', '#ffffff', '#ffd500', '#00d5ff'],
  ] },
  { slug: 'abstract-experimental', name: 'Abstract & Experimental', font: 'Space Grotesk', mono: 'Fira Code', radius: 18, glow: 10, specs: [
    ['liquid-chrome', 'Liquid Chrome', '#1a1c22', '#262a33', '#eef1f7', '#b8c6ff', '#ffc2e2', 'gradient-shift'],
    ['bauhaus', 'Bauhaus', '#f2ead8', '#fbf6e9', '#161616', '#d1341f', '#1d4ed8'],
    ['ink-bleed', 'Ink Bleed', '#101022', '#1a1a33', '#eeeaff', '#ff5d73', '#3ddad7', 'gradient-shift'],
    ['moire', 'Moire', '#0c1512', '#14221d', '#e6fff6', '#c6ff3d', '#ff6ad5'],
    ['prism-split', 'Prism Split', '#fcfcff', '#ffffff', '#1b1b2f', '#6d28d9', '#db2777', 'gradient-shift'],
    ['glitch-garden', 'Glitch Garden', '#13091a', '#20112b', '#f1ffe9', '#8cff66', '#ff3df0', 'particles'],
  ] },
  { slug: 'dark-monochrome', name: 'Dark & Monochrome', font: 'Inter', mono: 'JetBrains Mono', radius: 8, glow: 0, specs: [
    ['obsidian', 'Obsidian', '#050505', '#111111', '#e5e5e5', '#d4d4d4', '#8a8a8a'],
    ['charcoal', 'Charcoal', '#1b1b1d', '#242427', '#dcdce0', '#c8c8d0', '#909098'],
    ['mono-crimson', 'Mono Crimson', '#0d0708', '#180d0f', '#f0dfe1', '#ff4d5e', '#b8a0a3'],
    ['mono-cobalt', 'Mono Cobalt', '#06080f', '#0e1220', '#dde3f5', '#5b7cff', '#9aa4c4'],
    ['mono-emerald', 'Mono Emerald', '#050b08', '#0c1611', '#dcefe4', '#2fd58a', '#93ada0'],
    ['noir', 'Noir', '#0a0a0c', '#151519', '#f2f0ea', '#f2f0ea', '#8f8d88', 'rain'],
  ] },
  { slug: 'pastel-dreamy', name: 'Pastel & Dreamy', font: 'Poppins', mono: 'Fira Code', radius: 18, glow: 8, specs: [
    ['cotton-cloud', 'Cotton Cloud', '#f4f1ff', '#ffffff', '#2d2747', '#6f5bd6', '#c2477f'],
    ['peach-sorbet', 'Peach Sorbet', '#fff1ea', '#fffaf7', '#43241c', '#c95537', '#8a5fbf'],
    ['mint-macaron', 'Mint Macaron', '#eafaf3', '#fbfffd', '#143b30', '#177e66', '#b0527a'],
    ['lavender-dusk', 'Lavender Dusk', '#2a2440', '#373052', '#f1ecff', '#c4b0ff', '#ffb8d9', 'stars'],
    ['powder-sky', 'Powder Sky', '#eaf5ff', '#ffffff', '#17314d', '#2572c4', '#a05195'],
    ['rose-mist', 'Rose Mist', '#fdf0f3', '#fffafb', '#41202b', '#b83b64', '#4f7cac', 'particles'],
  ] },
  { slug: 'gaming-cyber', name: 'Gaming & Cyber', font: 'Space Grotesk', mono: 'Cascadia Code', radius: 2, glow: 20, specs: [
    ['neon-grid', 'Neon Grid', '#0a0014', '#160426', '#f4e9ff', '#ff2bd6', '#00f0ff', 'scanlines'],
    ['circuit-board', 'Circuit Board', '#03120c', '#082018', '#d8ffe9', '#00e58f', '#e8c547'],
    ['ranked-match', 'Ranked Match', '#0f1219', '#181d29', '#e9edf7', '#ff4655', '#3ee6c1'],
    ['boss-level', 'Boss Level', '#120606', '#200c0c', '#ffeceb', '#ff5a1f', '#ffd23f', 'particles'],
    ['hologram', 'Hologram', '#020d18', '#08192a', '#e0f7ff', '#4cc9ff', '#b388ff', 'scanlines'],
    ['loot-gold', 'Loot Gold', '#100d05', '#1c180a', '#fff6d6', '#ffcc33', '#9d6bff'],
  ] },
  { slug: 'warm-cozy', name: 'Warm & Cozy', font: 'Merriweather', mono: 'Source Code Pro', radius: 14, glow: 4, specs: [
    ['fireside', 'Fireside', '#1c100b', '#2a1a12', '#fbe9da', '#ff9249', '#e8c170', 'particles'],
    ['espresso', 'Espresso', '#1a120d', '#271c15', '#f1e3d3', '#d3a06a', '#8fae8b'],
    ['cinnamon-toast', 'Cinnamon Toast', '#fbf0e1', '#fff9ef', '#44260f', '#a8551b', '#7a4e8c'],
    ['wool-blanket', 'Wool Blanket', '#f3ece4', '#fbf7f2', '#352d29', '#99543f', '#4d7266'],
    ['lamplight', 'Lamplight', '#211a12', '#2f261a', '#f8ecd4', '#f0b95a', '#d9806a'],
    ['autumn-library', 'Autumn Library', '#1d130f', '#2b1d17', '#f3e4d0', '#d97b3f', '#a3a65a'],
  ] },
];

export function buildTokens(cat: Category, [, , bg, surface, text, accent, second, anim]: Spec): Tokens {
  const mode = lum(bg) < 0.2 ? 'dark' : 'light';
  const a = legible(accent, surface, 3);
  const b = legible(second, surface, 3);
  const editorBg = mix(bg, mode === 'dark' ? '#000000' : '#ffffff', 0.25);
  const code = (c: string) => legible(c, editorBg, 4.5);
  const on = contrast('#ffffff', a) >= contrast('#000000', a) ? '#ffffff' : '#000000';
  const border = mix(surface, text, 0.18);
  const sh = (y: number, blur: number, alpha: string) => ({ x: 0, y, blur, spread: 0, color: `#000000${alpha}` });
  const panel = { background: surface, foreground: legible(text, surface), border };
  return {
    mode,
    colors: {
      background: bg, surface, text: legible(text, bg, 7), textMuted: legible(mix(text, bg, 0.35), bg),
      primary: a, secondary: b, accent: b, link: legible(accent, bg),
      success: legible('#22a35a', bg), warning: legible('#d99100', bg), danger: legible('#e0393e', bg),
    },
    gradients: { primary: { angle: 135, stops: [a, b] }, backdrop: { angle: 160, stops: [bg, mix(bg, accent, 0.14), mix(bg, second, 0.08)] } },
    background: { type: 'gradient', color: bg, gradient: { angle: 160, stops: [bg, mix(bg, accent, 0.1)] }, overlay: '#00000000', blur: 0 },
    typography: { fontFamily: cat.font, monoFamily: cat.mono, baseSize: 15, lineHeight: 1.6, headingWeight: 700 },
    editor: { background: editorBg, foreground: code(text), cursor: a, selection: `${a}40`, lineHighlight: mix(editorBg, text, 0.06), gutter: mix(editorBg, text, 0.35) },
    syntax: {
      keyword: code(accent), string: code(second), number: code(mix(accent, '#f59e0b', 0.55)),
      comment: legible(mix(text, editorBg, 0.5), editorBg, 3), function: code(mix(second, '#3b82f6', 0.5)),
      type: code(mix(accent, '#14b8a6', 0.5)), variable: code(text), operator: code(mix(text, accent, 0.45)),
    },
    buttons: { background: a, foreground: on, hoverBackground: mix(a, on === '#ffffff' ? '#000000' : '#ffffff', 0.12), radius: cat.radius },
    panels: panel, cards: { ...panel },
    borders: { color: border, width: 1, radius: cat.radius, style: 'solid' },
    shadows: { small: sh(1, 3, '26'), medium: sh(6, 16, '33'), large: sh(18, 40, '40') },
    effects: { glow: cat.glow, glassBlur: anim ? 12 : 0, intensity: anim ? 0.35 : 0, animation: anim ?? 'none' },
  };
}

export const PRESETS = CATEGORIES.flatMap((c) => c.specs.map((s) => ({
  slug: s[0], name: s[1], category: c.slug,
  tags: [buildTokens(c, s).mode, ...(s[7] ? ['animated'] : [])],
  description: `${s[1]}: a ${buildTokens(c, s).mode} theme from the ${c.name} collection.`,
  tokens: buildTokens(c, s),
})));
