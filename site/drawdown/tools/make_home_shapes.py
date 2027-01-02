"""
Makes the files the Drawdown opening screen draws from, in site/drawdown/js/home/made/:

    shapes.json        the state outline, county outlines and rivers in picture units (0 to 10,000 across Missouri)
    counties.bin       which county each lens cell is in, one byte per cell (255 = outside Missouri)
    counties.bin.gz    the same, gzip-compressed, for the screen to fetch
    relief.webp        the land surface, shaded from a height grid (only with --heights, see below)

    python3 site/drawdown/tools/make_home_shapes.py [--heights PATH] [--check]

Where the inputs come from (all public, all already in this repository except the height grid):
    site/drawdown/basemap/overlays/state.geojson    Missouri's outline (U.S. Census Bureau TIGERweb, as the file says)
    site/drawdown/basemap/overlays/rivers.geojson   big rivers (USGS National Hydrography Dataset, stream order 5 and
                                                    up) with their width class; only classes 1 and 2 are drawn
    site/drawdown/data/counties.geojson             county outlines, names and GEOIDs (U.S. Census Bureau TIGERweb)
    site/drawdown/data/lens/index.json              the lens grid: its corner and the number of rows and columns
    --heights PATH                                  a NumPy .npy height grid in web-Mercator pixels at zoom 10 (512-pixel
                                                    tiles), starting at tile column 237 and tile row 383, made from the
                                                    same Mapzen Terrain Tiles (USGS 3DEP heights in the United States)
                                                    as the background map's hill shading (basemap/SOURCES.md). It is not
                                                    kept in the repository, so relief.webp is only remade when it is
                                                    given.

--check makes shapes.json and counties.bin in memory and says whether they equal the committed files, without writing.

This is a cleaned copy of the lab script the files were first made with: the same steps and numbers, reading repository
paths. Libraries: numpy, shapely 2, and (for relief.webp only) scipy and Pillow.
"""

import argparse
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np
import shapely
import shapely.geometry as sg

DRAWDOWN = Path(__file__).resolve().parents[1]
OUT = DRAWDOWN / "js" / "home" / "made"

# The picture's box (degrees) and the web-Mercator scale it is drawn in (512-pixel tiles at zoom 10).
WEST, EAST, SOUTH, NORTH = -95.79, -89.085, 35.985, 40.625
N = 512 * 1024
TILE_COLUMN, TILE_ROW = 237, 383      # where the height grid starts, in 512-pixel tiles
LENS_STEP = 64                        # lens cells per degree (data/lens/index.json)


def mx(lon):
    return (lon + 180) / 360 * N


def my(lat):
    return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N


WIDTH = mx(EAST) - mx(WEST)


def line(coords):
    """Longitude, latitude pairs as flat whole numbers in picture units, each point written as a step from the last
    (small numbers keep the file small). A point that rounds onto the one before it is dropped."""
    points = [(round((mx(a) - mx(WEST)) / WIDTH * 10000), round((my(b) - my(NORTH)) / WIDTH * 10000))
              for a, b in np.asarray(coords)[:, :2]]
    out, last = [], None
    for p in points:
        if p == last:
            continue
        out += [p[0] - (last[0] if last else 0), p[1] - (last[1] if last else 0)]
        last = p
    return out


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def county_polygons():
    """(name, GEOID, shape) for every county, in the file's order (the order counties.bin numbers them in)."""
    features = read_json(DRAWDOWN / "data" / "counties.geojson")["features"]
    return [(f["properties"]["name"], f["properties"]["geoid"], sg.shape(f["geometry"])) for f in features]


def make_shapes(polys):
    """shapes.json: outline, counties (name, GEOID, outlines, a point inside) and the narrower rivers."""
    state = sg.shape(read_json(DRAWDOWN / "basemap" / "overlays" / "state.geojson")["features"][0]["geometry"])
    counties = []
    for name, geoid, shape in polys:
        simple = shape.simplify(0.004)
        parts = list(simple.geoms) if simple.geom_type == "MultiPolygon" else [simple]
        inside = shape.representative_point()
        counties.append([name, geoid, [line(a.exterior.coords) for a in parts if a.area > 1e-4],
                         [round(inside.y, 4), round(inside.x, 4)]])
    rivers = []
    for feature in read_json(DRAWDOWN / "basemap" / "overlays" / "rivers.geojson")["features"]:
        width = feature["properties"]["width"]
        if width > 2:      # only the line classes the block slice draws
            continue
        cut = sg.shape(feature["geometry"]).simplify(0.004).intersection(state.buffer(0.01))
        for piece in (cut.geoms if hasattr(cut, "geoms") else [cut]):
            if piece.geom_type == "LineString" and piece.length > 0.03:
                rivers.append([width, line(piece.coords)])
    outline = state.simplify(0.0025)
    return {"west": WEST, "east": EAST, "south": SOUTH, "north": NORTH,
            "tall": round((my(SOUTH) - my(NORTH)) / WIDTH * 10000), "outline": line(outline.exterior.coords),
            "counties": counties, "rivers": rivers}


def make_counties_bin(polys):
    """One byte per lens cell: the index of the county the cell's middle is in, 255 outside Missouri."""
    lens = read_json(DRAWDOWN / "data" / "lens" / "index.json")
    rows, cols = lens["rows"], lens["cols"]
    X, Y = np.meshgrid(lens["lon0"] + (np.arange(cols) + 0.5) / LENS_STEP, lens["lat0"] + (np.arange(rows) + 0.5) / LENS_STEP)
    index = np.full((rows, cols), 255, np.uint8)
    for i, (_, _, shape) in enumerate(polys):
        b = shape.bounds
        near = (X > b[0]) & (X < b[2]) & (Y > b[1]) & (Y < b[3])
        hit = np.zeros_like(near)
        hit[near] = shapely.contains_xy(shape, X[near], Y[near])
        index[hit] = i
    return index.tobytes()


def paint_relief(heights_path):
    """relief.webp: light from the northwest (and a little from the west and north), greener where the land is rugged."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    H = np.load(heights_path, mmap_mode="r")
    x0, x1 = mx(WEST) - TILE_COLUMN * 512, mx(EAST) - TILE_COLUMN * 512
    y0, y1 = my(NORTH) - TILE_ROW * 512, my(SOUTH) - TILE_ROW * 512
    f = 4      # four by four pixels averaged into one
    h = np.array(H[int(y0) // f * f:int(y1) // f * f + f, int(x0) // f * f:int(x1) // f * f + f])
    h = h[:h.shape[0] // f * f, :h.shape[1] // f * f].reshape(h.shape[0] // f, f, -1, f).mean((1, 3)).astype(np.float32)
    pixel_m = 40075016.7 / N * f * math.cos(math.radians(38.3))
    shade = np.zeros_like(h)
    for sigma, weight, lift in [(0.7, 0.42, 7), (2.4, 0.36, 12), (8, 0.34, 26)]:
        smooth = gaussian_filter(h, sigma)
        gy, gx = np.gradient(smooth)
        gx *= lift / pixel_m
        gy *= lift / pixel_m
        norm = 1 / np.sqrt(1 + gx * gx + gy * gy)
        for azimuth, share in [(315, 0.62), (270, 0.2), (0, 0.18)]:
            r = math.radians(azimuth)
            shade += weight * share * ((0.707 + 0.707 * (-gx * math.sin(r) + gy * math.cos(r))) * norm - 0.707)
    shade = np.tanh(shade / np.percentile(np.abs(shade), 97) * 1.1)
    rough = gaussian_filter(np.abs(h - gaussian_filter(h, 6)), 10)
    wood = np.clip((rough - np.percentile(rough, 25)) / (np.percentile(rough, 85) - np.percentile(rough, 25)), 0, 1)[..., None]
    light = (0.60 + 0.40 * shade)[..., None].clip(0, 1)
    high = np.array([250, 248, 218]) * (1 - wood) + np.array([222, 238, 186]) * wood
    low = np.array([138, 150, 110]) * (1 - wood) + np.array([84, 122, 78]) * wood
    rgb = (low + (high - low) * light).clip(0, 255).astype(np.uint8)
    image = Image.fromarray(rgb).resize((1800, round(1800 * rgb.shape[0] / rgb.shape[1])), Image.LANCZOS)
    image.save(OUT / "relief.webp", quality=78, method=6)
    return image.size


def main(argv=None):
    parser = argparse.ArgumentParser(description="Make the Plate 8 opening screen's shapes, county cells and relief.")
    parser.add_argument("--heights", help="the background map build's height grid (.npy); relief.webp is remade only with it")
    parser.add_argument("--check", action="store_true", help="compare with the committed files and write nothing")
    args = parser.parse_args(argv)
    polys = county_polygons()
    shapes = json.dumps(make_shapes(polys), separators=(",", ":"))
    cells = make_counties_bin(polys)
    if args.check:
        same_shapes = (OUT / "shapes.json").read_text(encoding="utf-8") == shapes
        same_cells = (OUT / "counties.bin").read_bytes() == cells
        print(f"shapes.json {'matches' if same_shapes else 'differs from'} the committed file; "
              f"counties.bin {'matches' if same_cells else 'differs from'} the committed file.")
        return 0 if same_shapes and same_cells else 1
    (OUT / "shapes.json").write_text(shapes, encoding="utf-8")
    (OUT / "counties.bin").write_bytes(cells)
    (OUT / "counties.bin.gz").write_bytes(gzip.compress(cells, mtime=0))
    print(f"Wrote shapes.json, counties.bin and counties.bin.gz to {OUT}")
    if args.heights:
        print("relief.webp", paint_relief(args.heights))
    else:
        print("relief.webp kept as it is: give --heights to remake it.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
