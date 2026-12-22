"""
Draws the app icons in site/icons/ from the header mark.

The mark is the small gold outline of Missouri crossed by the navy
Missouri River that sits beside the title in the masthead (site/index.html).
This script copies its two shapes (the state outline and the river line)
and draws them, larger, on the Department's navy:

  icon.svg                 the icon as a drawing (any size), with rounded corners
  icon-maskable.svg        the same on a full navy square, with the mark kept
                           inside the middle "safe zone" (phones may cut the
                           icon to a circle or a rounded square)
  icon-192.png             192 by 192 pixels, rounded corners
  icon-512.png             512 by 512 pixels, rounded corners
  icon-maskable-512.png    512 by 512 pixels, full square (safe zone)
  apple-touch-icon.png     180 by 180 pixels, full square (iPhone and iPad
                           round the corners themselves)

The PNG files are drawn with Pillow (a Python imaging library) at four
times the size and then reduced, which gives smooth edges.

Run from the top folder of the repository (needs Python 3 and Pillow):
    python .github/scripts/make_icons.py
Run it again only if the mark or the colors change.
"""

from pathlib import Path

from PIL import Image, ImageDraw

NAVY = "#1E3A62"   # the Department's navy (--navy in site/css/style.css)
GOLD = "#F2A900"   # the Department's gold (--gold)

# The state outline, copied from the masthead mark in site/index.html
# (pairs of x y numbers, in a 32 by 29 box).
STATE = (
    "1.0 1.2 19.2 1.0 20.1 2.2 20.6 2.3 20.2 3.8 20.8 6.1 23.7 8.8 24.0 10.7 24.4 11.0 "
    "25.0 10.4 26.5 11.1 26.0 11.9 26.1 12.5 25.3 14.1 25.4 14.7 26.4 15.8 27.3 16.2 "
    "27.1 16.4 27.2 16.6 27.7 16.5 29.1 17.7 29.3 18.3 29.1 18.6 29.6 19.5 29.1 20.1 "
    "29.7 21.4 30.2 21.8 30.1 21.3 30.3 21.3 30.6 21.8 31.0 21.9 30.6 22.7 30.9 23.1 "
    "30.5 23.2 30.7 23.6 30.4 24.2 29.8 23.8 29.4 24.8 29.3 24.2 28.9 24.2 29.2 25.3 "
    "28.7 25.6 29.0 26.0 28.3 26.0 28.8 26.6 28.3 27.4 25.3 27.4 26.7 25.7 26.7 25.2 "
    "26.3 25.1 26.2 24.6 6.2 24.6 6.3 9.4 5.2 9.0 4.9 8.4 5.0 8.0 4.0 7.1 4.6 6.0 "
    "5.1 6.0 4.8 5.8 5.0 5.6 4.8 5.1 3.9 5.2 2.7 4.3 2.7 3.8 2.3 3.1 1.5 2.7 1.7 2.5 "
    "1.3 1.6 1.5 1.4 1.1 1.5"
)
# The river: the same curve as the masthead mark ("M4.6 8.6 C8.6 9.2
# 11.4 13.6 15.6 12.7 S21.9 11.0 25.6 12.2"), as two curved pieces.
RIVER_SVG = "M4.6 8.6 C8.6 9.2 11.4 13.6 15.6 12.7 S21.9 11.0 25.6 12.2"
RIVER_CURVES = [
    ((4.6, 8.6), (8.6, 9.2), (11.4, 13.6), (15.6, 12.7)),
    # "S" repeats the last control point mirrored: 2 * (15.6, 12.7) - (11.4, 13.6).
    ((15.6, 12.7), (19.8, 11.8), (21.9, 11.0), (25.6, 12.2)),
]
RIVER_WIDTH = 1.7
# The middle of the mark's shapes, so the mark can be centered on the icon.
MARK_CENTER = (16.0, 14.2)

# How big the mark is drawn, as a multiple of its own 32-unit box, on a
# 512-unit icon. Rounded icon: the mark fills about three quarters of the
# width. Full-square icons: smaller, so the whole state stays inside the
# circle in the middle 80% of the icon that phones never cut off.
SCALE_ROUNDED = 12.5
SCALE_FULL = 9.5
CORNER_RADIUS = 96  # rounded corners of icon.svg and the rounded PNGs, on a 512 icon

ICON_FOLDER = Path(__file__).resolve().parents[2] / "site" / "icons"


def state_points():
    """The outline as a list of (x, y) pairs."""
    numbers = [float(n) for n in STATE.split()]
    return list(zip(numbers[0::2], numbers[1::2]))


def river_points(steps=200):
    """Points along the river curve, close enough together to look smooth."""
    points = []
    for p0, p1, p2, p3 in RIVER_CURVES:
        for i in range(steps + 1):
            t = i / steps
            a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
            points.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
                           a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return points


def svg(scale, rounded):
    """The icon as an SVG drawing on a 512 by 512 box."""
    corner = f' rx="{CORNER_RADIUS}"' if rounded else ""
    move = f"translate(256 256) scale({scale}) translate({-MARK_CENTER[0]} {-MARK_CENTER[1]})"
    outline = "M" + " ".join(f"{x} {y}" for x, y in state_points()) + "Z"
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n'
        "  <!-- Missouri Water Data Hub app icon: the gold outline of Missouri crossed by\n"
        "       the Missouri River, on navy. Made by .github/scripts/make_icons.py. -->\n"
        f'  <rect width="512" height="512"{corner} fill="{NAVY}"/>\n'
        f'  <g transform="{move}">\n'
        f'    <path fill="{GOLD}" d="{outline}"/>\n'
        f'    <path fill="none" stroke="{NAVY}" stroke-width="{RIVER_WIDTH}" stroke-linecap="round" '
        f'stroke-linejoin="round" d="{RIVER_SVG}"/>\n'
        "  </g>\n"
        "</svg>\n"
    )


def png(size, scale, rounded):
    """The icon as a PNG picture of size by size pixels."""
    big = size * 4  # drawn four times larger, then reduced for smooth edges
    unit = big / 512  # pixels per unit of the 512-unit icon
    image = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if rounded:
        draw.rounded_rectangle([0, 0, big - 1, big - 1], radius=CORNER_RADIUS * unit, fill=NAVY)
    else:
        draw.rectangle([0, 0, big, big], fill=NAVY)

    def place(x, y):
        # From the mark's own units to pixels on the icon, centered.
        return ((256 + (x - MARK_CENTER[0]) * scale) * unit, (256 + (y - MARK_CENTER[1]) * scale) * unit)

    draw.polygon([place(x, y) for x, y in state_points()], fill=GOLD)
    # The river is drawn as a row of overlapping navy dots along the curve,
    # which gives an even line with round ends (like stroke-linecap="round").
    half = RIVER_WIDTH * scale * unit / 2
    for x, y in (place(x, y) for x, y in river_points()):
        draw.ellipse([x - half, y - half, x + half, y + half], fill=NAVY)
    return image.resize((size, size), Image.LANCZOS)


def main():
    ICON_FOLDER.mkdir(parents=True, exist_ok=True)
    (ICON_FOLDER / "icon.svg").write_text(svg(SCALE_ROUNDED, rounded=True), encoding="utf-8")
    (ICON_FOLDER / "icon-maskable.svg").write_text(svg(SCALE_FULL, rounded=False), encoding="utf-8")
    png(192, SCALE_ROUNDED, rounded=True).save(ICON_FOLDER / "icon-192.png", optimize=True)
    png(512, SCALE_ROUNDED, rounded=True).save(ICON_FOLDER / "icon-512.png", optimize=True)
    png(512, SCALE_FULL, rounded=False).save(ICON_FOLDER / "icon-maskable-512.png", optimize=True)
    # iPhone and iPad: a full square; the mark a little larger than the maskable one.
    png(180, 11.0, rounded=False).convert("RGB").save(ICON_FOLDER / "apple-touch-icon.png", optimize=True)
    for path in sorted(ICON_FOLDER.iterdir()):
        print(f"wrote {path.relative_to(ICON_FOLDER.parents[1])} ({path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
