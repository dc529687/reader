# Reader

A minimalist speed reading trainer deployed on Cloudflare Workers at [reader.dc529687.workers.dev](https://reader.dc529687.workers.dev).

## Features

- **Distraction-free black canvas**: Pure `#000000` background with `#ffffff` text in **Libertinus Serif** at `24px`.
- **Smooth red-dot pacer**: Tracks smoothly left-to-right above each line at your exact target reading speed (WPM), wrapping cleanly across multi-line chunks and paragraphs.
- **Chunk & paragraph replacement**: Displays `N` words at a time (from a single word up to full paragraphs) and swiftly replaces the block as soon as the red dot finishes sweeping across it.
- **Endless coherent prose**: Pre-buffers fresh random sentences and paragraphs from Cloudflare Workers AI tailored to 5 vocabulary complexity tiers, with an instant local fallback library so reading never stalls.
- **Auto-hiding HUD**: Controls fade out completely during active playback and reappear on mouse move, tap, or keyboard shortcut.

## Controls

| Input | Action |
| --- | --- |
| `Space` | Play / Pause |
| `S` | Toggle settings panel |
| `R` | Load fresh text |
| `↑` / `↓` | Adjust speed (±25 WPM) |
| `←` / `→` | Adjust words shown at once |
| `Esc` | Close settings panel |

## Deployment

Connected to Cloudflare Workers Builds (`npx wrangler deploy`) from the `main` branch.
