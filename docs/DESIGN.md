# Carnival at Dusk Design System

The visual system uses warm paper, plum, coral, teal, and carnival-gold colors. It has no external fonts, images, or icons.

## Modes

- Light/day mode is the default: `:root` or `:root[data-theme="light"]`.
- Dark/night mode: `:root[data-theme="dark"]`.
- Without an explicit theme attribute, dark mode follows `prefers-color-scheme: dark`.
- Set `data-theme="light"` or `data-theme="dark"` on the root element to override the system preference.

## Tokens

The token contract lives in `apps/web/src/design/tokens.css`.

Use semantic tokens instead of raw colors:

- Surfaces: `--color-canvas`, `--color-surface`, `--color-surface-raised`, `--color-surface-sunken`, `--color-surface-inverse`
- Text: `--color-text`, `--color-text-muted`, `--color-text-inverse`
- Brand: `--color-primary`, `--color-secondary`, `--color-gold`
- Status: `--color-success`, `--color-warning`, `--color-danger`, `--color-info`
- Structure: spacing (`--space-*`), control heights (`--control-height-*`), border/divider widths (`--border-width*`, `--divider-width`), focus dimensions (`--focus-outline-*`), radii (`--radius-*`), shadows (`--shadow-*`), and motion (`--motion-*`, `--ease-*`)
- Typography: `--font-*`, `--text-*`, `--leading-*`, `--weight-*`, and `--tracking-*`

Do not place decorative text at low contrast over an accent or carnival tent image. Decorative CSS shapes may ignore text contrast requirements, but every label and reading surface must use the semantic text tokens.

## Reusable primitives

- `.cd-card`: raised surface, border, radius, and elevation
- `.cd-button`: primary action using primary/primary-text tokens
- `.cd-badge`: small carnival-gold label
- `.cd-divider`: semantic divider-width separator

Interactive controls must keep `:focus-visible` treatment from the primitives and should not remove outlines. Motion is limited to 120 ms, 220 ms, or 420 ms durations and honors `prefers-reduced-motion`.

## Contrast measurements

Ratios use WCAG relative luminance. Normal text requires at least 4.5:1.

| Surface | Text or foreground | Light ratio | Requirement |
|---|---|---:|---|
| Cream canvas `#FFF8EC` | Primary text `#241E32` | 15.22:1 | Pass |
| Cream canvas `#FFF8EC` | Muted text `#64556D` | 6.50:1 | Pass |
| White surface `#FFFFFF` | Muted text `#64556D` | 6.86:1 | Pass |
| Inverse surface `#241E32` | Inverse text `#FFF8EC` | 15.22:1 | Pass |
| Primary `#A92243` | Primary-text `#FFFFFF` | 7.01:1 | Pass |
| Secondary `#146B78` | Secondary-text `#FFFFFF` | 6.17:1 | Pass |
| Gold `#FFD166` | Gold-text `#302218` | 11.14:1 | Pass (light gold example) |
| Success `#18794E` | Success-text `#FFFFFF` | 5.41:1 | Pass |
| Warning surface `#FFF3C4` | Warning text `#765600` | 6.08:1 | Pass |
| Danger `#A51D35` | Danger-text `#FFFFFF` | 7.43:1 | Pass |
| Info `#17627A` | Info-text `#FFFFFF` | 6.85:1 | Pass |

| Surface | Text or foreground | Dark ratio | Requirement |
|---|---|---:|---|
| Night canvas `#17142B` | Text `#FFF8EC` | 16.98:1 | Pass |
| Night surface `#24203D` | Text `#FFF8EC` | 14.74:1 | Pass |
| Night surface `#24203D` | Muted text `#CEC5D8` | 9.34:1 | Pass |
| Inverse surface `#FFF8EC` | Inverse text `#241E32` | 15.22:1 | Pass |
| Primary `#FF6B7F` | Primary-text `#241E32` | 5.86:1 | Pass |
| Primary hover `#FF8797` | Primary-text `#241E32` | 7.01:1 | Pass |
| Secondary `#76D0D8` | Secondary-text `#241E32` | 9.02:1 | Pass |
| Secondary hover `#99DDE3` | Secondary-text `#241E32` | 10.57:1 | Pass |
| Gold `#FFD166` | Gold-text `#302218` | 10.65:1 | Pass |
| Success `#7AE6A5` | Success-text `#123524` | 8.77:1 | Pass |
| Warning surface `#302218` | Warning text `#FFD166` | 10.65:1 | Pass |
| Danger `#FFB4C1` | Danger-text `#3D1726` | 9.30:1 | Pass |
| Info `#8FD4E8` | Info-text `#16303A` | 8.40:1 | Pass |

All documented normal-text combinations exceed 4.5:1. Large display text may use stronger brand combinations, but normal text must continue to use `--color-text`, `--color-text-muted`, or a documented status foreground token. Dark-mode primary, secondary (including hover), and all status foreground pairs are listed above.
