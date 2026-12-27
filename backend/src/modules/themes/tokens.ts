import { z } from 'zod';

export const SCHEMA_VERSION = 1;
export const MIN_EXTENSION_VERSION = '1.0.0';

// Only closed formats: no free-form CSS, URLs or script can reach the extension.
const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'Use #rrggbb or #rrggbbaa');
const px = (max: number, min = 0) => z.number().min(min).max(max);
const gradient = z.strictObject({ angle: z.number().int().min(0).max(360), stops: z.array(color).min(2).max(5) });
const shadow = z.strictObject({ x: px(64, -64), y: px(64, -64), blur: px(128), spread: px(64, -64), color });
export const FONTS = ['system-ui', 'Inter', 'Roboto', 'Nunito', 'Poppins', 'Lora', 'Merriweather', 'Space Grotesk', 'IBM Plex Sans'] as const;
export const MONO_FONTS = ['ui-monospace', 'JetBrains Mono', 'Fira Code', 'Source Code Pro', 'IBM Plex Mono', 'Space Mono', 'Cascadia Code'] as const;
const surface = z.strictObject({ background: color, foreground: color, border: color });

export const tokensSchema = z.strictObject({
  mode: z.enum(['light', 'dark']),
  colors: z.strictObject({
    background: color, surface: color, text: color, textMuted: color, primary: color, secondary: color,
    accent: color, link: color, success: color, warning: color, danger: color,
  }),
  gradients: z.strictObject({ primary: gradient, backdrop: gradient }),
  background: z.strictObject({
    type: z.enum(['solid', 'gradient', 'image']),
    color, gradient: gradient.optional(),
    /** Uploaded asset id; only valid with type "image". */
    imageAssetId: z.uuid().optional(),
    overlay: color, blur: px(40),
  }).refine((b) => (b.type === 'image') === !!b.imageAssetId, 'imageAssetId is required for, and only for, image backgrounds')
    .refine((b) => b.type !== 'gradient' || !!b.gradient, 'gradient is required for gradient backgrounds'),
  typography: z.strictObject({
    fontFamily: z.enum(FONTS), monoFamily: z.enum(MONO_FONTS),
    baseSize: px(22, 12), lineHeight: z.number().min(1.1).max(2.2), headingWeight: z.number().int().min(400).max(900),
  }),
  editor: z.strictObject({ background: color, foreground: color, cursor: color, selection: color, lineHighlight: color, gutter: color }),
  syntax: z.strictObject({ keyword: color, string: color, number: color, comment: color, function: color, type: color, variable: color, operator: color }),
  buttons: z.strictObject({ background: color, foreground: color, hoverBackground: color, radius: px(32) }),
  panels: surface,
  cards: surface,
  borders: z.strictObject({ color, width: px(6), radius: px(32), style: z.enum(['solid', 'dashed', 'double']) }),
  shadows: z.strictObject({ small: shadow, medium: shadow, large: shadow }),
  effects: z.strictObject({
    glow: px(40), glassBlur: px(40), intensity: z.number().min(0).max(1),
    animation: z.enum(['none', 'stars', 'aurora', 'rain', 'snow', 'particles', 'scanlines', 'gradient-shift']),
  }),
});
export type Tokens = z.infer<typeof tokensSchema>;
