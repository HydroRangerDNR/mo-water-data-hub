# App icons

The icons used when the hub is installed as an app (listed in
`../manifest.webmanifest`). Each is the masthead's mark, the gold outline of
Missouri crossed by the Missouri River, on the Department's navy.

| File | Used for |
|---|---|
| `icon.svg` | Any size (browsers that read SVG icons) |
| `icon-192.png`, `icon-512.png` | App lists, the taskbar and the Start menu |
| `icon-maskable-512.png` (from `icon-maskable.svg`) | Phones that cut icons to a circle or rounded square: the mark sits inside the middle safe zone |
| `apple-touch-icon.png` | iPhone and iPad home screens (180 by 180) |

All are drawn by `.github/scripts/make_icons.py` (Python with Pillow) from
the same outline as the masthead. Run it again only if the mark or the
colors change.
