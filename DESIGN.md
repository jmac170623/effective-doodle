# 365 Travel — Design System

> **Quiet concierge.** A warm, paper-toned booking site where the hotel photos and the price do the talking, one gold action leads every screen, and a serif headline says "premium" without shouting.

Status: **preview built on the local branch** (tokens and the main components). The tokens below replace the ad-hoc values in `css/styles.css`. Brand assets stay as they are: the 365 Travel logo, the ink / gold / cream palette, Fraunces + Inter, and all current copy.

---

## 1. Why this direction

We compared four real sites from the UXKIN library (viewable at https://uxkin.com/web). UXKIN has few hotel brands, so two are booking sites and two are premium editorial references:

| Site | What it is | What we take (the pattern, not the look) |
|---|---|---|
| **Airbnb** | Stays booking | The search bar *is* the hero. Photo-first listing cards with no border or shadow. One saturated colour, used only for the main action. A tight, consistent radius set (12px cards, pill controls). |
| **Raus** | Cabin booking, editorial | Warm cream "paper" canvas instead of white. The booking bar is the single loudest surface on the page. Photos sit directly on the canvas with a radius and no frame. No drop shadows on content. |
| **Trawelt** | Luxury travel agency | A light serif used *only* for large display headings, paired with a calm sans for everything functional. Elevation comes from contrast and hairlines, not shadows. |
| **Wealthsimple** | Premium "boutique" brand (not travel) | A warm neutral stack (paper → linen → stone hairline) carries the premium feel, not accents. Serif display + sans body split is strict. Generous section spacing, hairline dividers instead of cards. |

What they share, and what 365 Travel currently lacks:

1. **One action colour, used once per surface.** Today gold is used for buttons, glows, eyebrows, icons and borders, so the "Search" button doesn't stand out.
2. **Very few radii and almost no shadows.** Today the CSS has 2, 4, 16, 18, 20, 24px and pill radii, plus several gold-tinted glows.
3. **A real type scale.** Today there are about 25 font sizes (.66rem to 3.6rem).
4. **Photos as the card.** Cards lose their chrome; the image, name and price carry them.

What we deliberately **don't** take: Airbnb's cool grey canvas and coral, Raus's marigold and green, Trawelt's black/green bands, Wealthsimple's 100px card radius and 3D art. 365 Travel keeps its own ink, gold and cream.

---

## 2. Colour

Light theme only (the site has no dark mode; the hero scrim, the CTA banner and the footer are ink surfaces within the light theme).

### Neutrals

| Token | Value | Role |
|---|---|---|
| `--ink` | `#14181f` | Headings, body text on light, dark surfaces (footer, CTA banner, hero scrim), secondary filled buttons. 16.4:1 on cream. |
| `--ink-2` | `#1f2530` | Raised surface on ink (footer cards, dropdowns on dark). |
| `--text` | `#201c14` | Long-form body text (warm near-black). |
| `--muted` | `#6f6656` | Secondary text, helper text, metadata, "per night" lines. 5.2:1 on cream, 4.6:1 on cream-alt. |
| `--muted-on-ink` | `#a89f8c` | Secondary text on ink surfaces. 6.8:1. |
| `--cream` | `#f8f5ef` | Page canvas ("paper"). Default background everywhere. |
| `--cream-alt` | `#efe8da` | Alternate section band, input fill, hover wash. |
| `--white` | `#ffffff` | Raised surfaces only: search panel, dialogs, dropdowns, rate cards. |
| `--border` | `#e5ddc9` | 1px hairlines: dividers, input borders, card outlines where needed. |

### Brand and action

| Token | Value | Role |
|---|---|---|
| `--gold` | `#b6904f` | **The action colour.** Fill of the primary button (Search, Continue to secure payment, Reserve). Ink text on it: 6.0:1. **Never** used as text on cream (2.7:1 fails). At most one gold-filled button per visible surface. |
| `--gold-dark` | `#7d6226` | Gold as *text*: links, eyebrows, selected states, star ratings on light. 5.3:1 on cream. Also the hover fill of the primary button (white text 5.8:1). |
| `--gold-light` | `#e4cb96` | Gold as text or icon on ink surfaces (11.3:1), and the focus ring colour on dark. |

### Status

| Token | Value | Role |
|---|---|---|
| `--success` | `#2e6b3f` | Free cancellation, breakfast included, booking confirmed. 5.9:1 on cream. |
| `--warning` | `#8a5a00` | Limited availability. 5.5:1 on cream. |
| `--error` | `#b3261e` | Non-refundable tag, field errors, payment failure. 6.0:1 on cream; 5.5:1 on its 10% tint. |

Status colours are text and 1px borders; backgrounds use a 10% tint of the same colour.

**Rules**
- No gradients except the existing photographic hero scrim (ink, 0 → 70%).
- No coloured glows. Gold never appears in a shadow.
- Focus ring: 2px `--ink` outline with 2px offset on light; 2px `--gold-light` on ink.

---

## 3. Typography

Two families, already loaded. Fraunces is the "premium" voice and appears only at display sizes; Inter does all the work.

| Family | Use | Weights |
|---|---|---|
| **Fraunces** (`--font-display`) | h1, h2, and the hotel name on the detail page. Nothing below 28px. | 500 (headings), 600 italic for one-word emphasis only |
| **Inter** (`--font-body`) | Everything else: h3/h4, body, labels, buttons, prices, nav. | 400 body, 500 labels/buttons, 600 prices and h3 |

Weight 700 is dropped. Prices use `font-variant-numeric: tabular-nums`.

### Scale (8 steps)

| Token | Size | Line height | Tracking | Use |
|---|---|---|---|---|
| `--text-xs` | 12px / .75rem | 1.4 | +0.04em, uppercase | Eyebrows, badges, field labels in the search bar |
| `--text-sm` | 14px / .875rem | 1.45 | 0 | Metadata, helper text, footer links, "per night" |
| `--text-base` | 16px / 1rem | 1.6 | 0 | Body, inputs, buttons. Minimum for reading text. |
| `--text-lg` | 18px / 1.125rem | 1.5 | 0 | Lead paragraphs, card hotel names, total price on cards |
| `--text-xl` | 22px / 1.375rem | 1.3 | -0.01em | h3, section sub-heads, rate totals |
| `--text-2xl` | 28px / 1.75rem | 1.2 | -0.01em | h2 on phones, hotel name on detail page (Fraunces) |
| `--text-3xl` | clamp(32px, 3.4vw, 44px) | 1.1 | -0.015em | h2 (Fraunces) |
| `--text-4xl` | clamp(40px, 5vw, 64px) | 1.05 | -0.02em | h1 / hero only (Fraunces) |

Measure: body copy max 68ch. Headlines left-aligned except the hero; `text-wrap: balance` on headings, `pretty` on paragraphs.

---

## 4. Spacing and layout

8px base, with a 4px half-step for tight UI.

| Token | Value |
|---|---|
| `--space-1` | 4px |
| `--space-2` | 8px |
| `--space-3` | 12px |
| `--space-4` | 16px |
| `--space-5` | 24px |
| `--space-6` | 32px |
| `--space-7` | 48px |
| `--space-8` | 64px |
| `--space-9` | 96px |

- Content width: **1180px** (unchanged), 24px side padding (16px under 600px).
- Section padding: 96px desktop, 64px tablet, 48px phone.
- Card grid gap: 24px. Gap between image and caption: 12px.
- Header height: 72px (from 84px).

---

## 5. Shape and depth

Three radii, two shadows. That's all.

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 8px | Inputs, selects, small chips, dropdown items |
| `--radius-md` | 16px | Cards, photos, dialogs, the search panel, rate cards |
| `--radius-pill` | 999px | Buttons, filter chips, badges, the search submit |

| Token | Value | Use |
|---|---|---|
| `--shadow-raised` | `0 1px 2px rgba(20,24,31,.06), 0 8px 24px rgba(20,24,31,.08)` | Things that float over content: hero search panel, sticky mobile apply bar, dropdowns |
| `--shadow-overlay` | `0 24px 64px rgba(20,24,31,.24)` | Dialogs and the lightbox only |

Content cards (hotels, destinations, USP tiles) get **no shadow and no border**; on hover the photo scales to 1.03 inside its radius. No `translateY` lifts.

---

## 6. Components

### Buttons
All pill-shaped, Inter 500, 16px, min-height 48px (44px in dense rows), padding 12px 24px.

| Variant | Rest | Hover | Focus | Disabled |
|---|---|---|---|---|
| **Primary** (gold) | `--gold` fill, `--ink` text | `--gold-dark` fill, white text | 2px ink outline, 2px offset | `--cream-alt` fill, `--muted` text, no pointer |
| **Secondary** (ink) | `--ink` fill, white text | `--ink-2` fill | same | same |
| **Outline** | transparent, 1px `--ink` border, ink text | `--cream-alt` fill | same | border `--border`, text `--muted` |
| **Quiet** (text) | `--gold-dark` text, no fill | underline | same | `--muted` |

Rules: one primary per surface. "View rooms" on result cards is Outline. No shimmer (`.btn-primary::after`), no glow, no lift.

### Search bar (the signature component)
- Desktop: a single white panel, `--radius-md`, `--shadow-raised`, sitting over the hero photo. Four fields in a row: Destination, Check-in, Check-out, Guests. Each field: `--text-xs` uppercase label in `--muted` above a 48px input (`--radius-sm`, cream fill). Gold pill "Search" at the right end of the row.
- Phone: the existing 2-column grid (destination and guests full width), same panel.
- Errors: `--error` text under the field and a 1px `--error` border on that field only.

### Inputs and selects
Height 48px, `--white` fill on light (or `--cream-alt` inside white panels), 1px `--border`, `--radius-sm`. Focus: border `--ink` plus the focus ring. Placeholder `--muted`.

### Hotel result row (search results)
A white row, `--radius-md`, 1px `--border`, no shadow, no lift (border darkens to `--muted` on hover). Photo on the left (on top on phones), then hotel name and tags, then a price column: **total** in Inter 600 `--text-xl` (tabular figures), "total" and "£Y per night · N nights" in `--text-sm` `--muted`, and an Outline "View rooms" button. Tags are pill chips with a 10% status tint: "Free cancellation" and "Breakfast included" in success green, "Non-refundable" in error red.

### Destination / popular-hotel card (homepage)
The photo is the card: `--radius-md`, no border or shadow; on hover the photo scales to 1.03. Name in Inter 600 `--text-lg` and place in `--text-sm` `--muted` sit on the canvas below.

### Rate card (hotel detail)
White surface, `--radius-md`, 1px `--border`. Room name (Inter 600), board and cancellation terms with status colour, bold total, per-night line, primary button. The cheapest room stays expanded.

### Dialogs (review step, lightbox)
White, `--radius-md`, `--shadow-overlay`, 32px padding, ink scrim at 60%. Sticky action bar on phones (as built).

### Navigation
Cream header (as today), 72px, sticky, 1px `--border` bottom edge. Logo left, links in Inter 500 `--text-sm` `--ink` with a 1px `--gold-dark` underline on hover/current. The header "Search" CTA appears only after the search panel scrolls out, as a gold pill.

### Footer
Ink surface, link columns, column headings `--text-xs` uppercase in `--gold-light`, links `--text-sm` in `--muted-on-ink`. Newsletter input on `--ink-2`.

### Eyebrows
`--text-xs` uppercase in `--gold-dark` (on light) or `--gold-light` (on ink). Kept as a brand choice but limited to **one per section**, and not above the hero headline and the search bar at the same time.

---

## 7. Imagery and icons

- **Photography is the product.** Hotel and destination photos fill their card edge to edge with `--radius-md`, no frames, borders or colour overlays. Warm, natural light; avoid heavy filters.
- Hero: one full-bleed photograph with the ink scrim for legibility. No carousels.
- Destination tiles: photo with the city name set on a bottom ink scrim, Inter 600 white.
- **Icons:** one outlined set at 1.5px stroke (Lucide-style), 20px in UI, 24px in USP tiles, coloured `--ink` on light and `--gold-light` on ink. No emoji, no filled icon mixes, no icon in a coloured circle.

---

## 8. Motion

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(.165,.84,.44,1)` | Anything entering, revealing or responding to a click |
| `--ease-in-out` | `cubic-bezier(.645,.045,.355,1)` | On-screen morphs (FAQ +/−, select chevron) |
| `ease` | built in | Colour and background hover changes |
| `--dur-press` | 100ms | Button press (`scale(.97)`) |
| `--dur-hover` | 150ms | Hover colours, dropdowns opening |
| `--dur-ui` | 200ms | Nav underline, header CTA, back-to-top, FAQ |
| `--dur-reveal` | 500ms | Hero entrance and scroll reveals |

- **Hero:** eyebrow, headline, lead and search panel rise 12px and fade in, 70ms apart. Finished by ~700ms so search is usable almost at once.
- **Scroll reveals:** move only (16px rise, no fade), so content is always readable after an anchor jump. Section heads split into eyebrow / heading / intro, 60ms apart.
- **Popular hotels:** fade and rise 8px as they arrive from the API, 70ms apart.
- **Hover** effects (photo zoom to 1.03, nav underline, gold text) apply only on devices with a real pointer: `@media (hover: hover) and (pointer: fine)`.
- Animate `transform` and `opacity` only (the scroll progress bar uses `scaleX`, not width). Never `transition: all`.
- Exits are ~25% faster than entrances (header CTA: 200ms in, 150ms out).
- Small controls get at least a 40px hit area via a pseudo-element.
- Under `prefers-reduced-motion: reduce`, all animation and transition time is removed and smooth scrolling is off.

---

## 9. CSS tokens to add (when building)

```css
:root {
  /* colour (existing values kept) */
  --ink: #14181f; --ink-2: #1f2530; --text: #201c14;
  --muted: #6f6656; --muted-on-ink: #a89f8c;
  --cream: #f8f5ef; --cream-alt: #efe8da; --white: #ffffff; --border: #e5ddc9;
  --gold: #b6904f; --gold-dark: #7d6226; --gold-light: #e4cb96;
  --success: #2e6b3f; --warning: #8a5a00; --error: #b3261e;

  /* type */
  --font-display: "Fraunces", Georgia, serif;
  --font-body: "Inter", "Segoe UI", sans-serif;
  --text-xs: .75rem; --text-sm: .875rem; --text-base: 1rem; --text-lg: 1.125rem;
  --text-xl: 1.375rem; --text-2xl: 1.75rem;
  --text-3xl: clamp(2rem, 3.4vw, 2.75rem); --text-4xl: clamp(2.5rem, 5vw, 4rem);

  /* space */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 24px; --space-6: 32px; --space-7: 48px; --space-8: 64px; --space-9: 96px;

  /* shape */
  --radius-sm: 8px; --radius-md: 16px; --radius-pill: 999px;
  --shadow-raised: 0 1px 2px rgba(20,24,31,.06), 0 8px 24px rgba(20,24,31,.08);
  --shadow-overlay: 0 24px 64px rgba(20,24,31,.24);
  --header-h: 72px;
}
```

Pages then use only these names: no raw hex, px radius or shadow values outside `:root`.

---

## 10. Do / don't

**Do**
- Keep gold for the one action that moves a booking forward.
- Let photos and the total price carry cards.
- Use hairlines and the cream/cream-alt/white stack to separate things.
- Use Fraunces only at 28px and above.

**Don't**
- Put gold text on cream (use `--gold-dark`), or gold in shadows.
- Add borders *and* shadows to the same element.
- Introduce a new radius, shadow, font size or colour outside these tokens.
- Centre long paragraphs, or stack an eyebrow, a headline and a second eyebrow.
