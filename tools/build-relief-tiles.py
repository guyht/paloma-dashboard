#!/usr/bin/env python3
"""Build app-relative, lossless Terrain RGB tiles from a local NOAA ERDDAP ETOPO subset.

Usage: python build-relief-tiles.py SOURCE.nc OUTPUT_DIRECTORY
Requirements: NumPy, SciPy, Pillow. The NOAA input itself is not bundled.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.io import netcdf_file
from scipy.interpolate import RegularGridInterpolator
from PIL import Image

TILE = 256
FIRST_ZOOM, LAST_ZOOM = 7, 9
# Complete z7 tiles, covering both sides of Panama and the Caribbean approaches.
FIRST_X, STOP_X, FIRST_Y, STOP_Y = 35, 37, 60, 62
ATTRIBUTION = "NOAA NCEI ETOPO 2022 · 15 arc-second · planning only"
SOURCE = "https://www.ncei.noaa.gov/products/etopo-global-relief-model"


def lon(x, n):
    return x / n * 360 - 180


def lat(y, n):
    return np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / n))))


def encode(height):
    # Terrarium stores signed elevation in metres with a 32768 m offset.
    if not (np.isfinite(height).all() and np.min(height) >= -32768 and np.max(height) < 32768):
        raise ValueError("Invalid or missing elevations within the requested tile")
    rgb = np.rint((height + 32768) * 256).astype(np.uint32)
    return np.stack((rgb >> 16, (rgb >> 8) & 255, rgb & 255), axis=-1).astype(np.uint8)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with netcdf_file(args.source, "r", mmap=False) as data:
        y, x, z = (data.variables[key].data.copy() for key in ("latitude", "longitude", "z"))
        meta = data.variables["z"]
        for key in ("_FillValue", "missing_value"):
            if (value := getattr(meta, key, None)) is not None:
                z[z == value] = np.nan
    if z.shape != (len(y), len(x)) or not (np.diff(y) > 0).all() or not (np.diff(x) > 0).all():
        raise ValueError("Expected a regular ETOPO geographic grid with increasing coordinates")
    if not (np.allclose(np.diff(y), 1/240) and np.allclose(np.diff(x), 1/240)):
        raise ValueError("Expected the original 15 arc-second ETOPO grid")
    grid = RegularGridInterpolator((y, x), z, bounds_error=True, method="linear")
    meters = []
    half_pixels = (np.arange(TILE) + 0.5) / TILE
    for level in range(FIRST_ZOOM, LAST_ZOOM + 1):
        count = 2**level
        mul = 2**(level-FIRST_ZOOM)
        for tx in range(FIRST_X*mul, STOP_X*mul):
            lon_px = lon(tx + half_pixels, count)
            for ty in range(FIRST_Y*mul, STOP_Y*mul):
                lat_px = lat(ty + half_pixels, count)
                rows, cols = np.meshgrid(lat_px, lon_px, indexing="ij")
                values = grid((rows, cols))
                rgb = encode(values)
                path = args.output / f"{level}/{tx}/{ty}.png"
                path.parent.mkdir(parents=True, exist_ok=True)
                Image.fromarray(rgb).save(path, format="PNG", compress_level=6)
                with Image.open(path) as check:
                    read = np.asarray(check).astype(np.float64)
                    decoded = read[:,:,0]*256 + read[:,:,1] + read[:,:,2]/256 - 32768
                    if np.max(np.abs(decoded-values)) > 1/512 + 1e-8:
                        raise ValueError("Unexpected Terrarium quantization error")
                meters.append((float(values.min()), float(values.max())))
    low, high = min(x[0] for x in meters), max(x[1] for x in meters)
    if not low < 0 < high:
        raise ValueError("Pack must contain both land and seabed")
    n = 2**FIRST_ZOOM
    config = {
        "tiles": "relief/panama-etopo-2022-v1/{z}/{x}/{y}.png",
        "bounds": [lon(FIRST_X,n), float(lat(STOP_Y,n)), lon(STOP_X,n), float(lat(FIRST_Y,n))],
        "encoding": "terrarium", "minzoom": FIRST_ZOOM, "maxzoom": LAST_ZOOM,
        "attribution": ATTRIBUTION
    }
    with args.source.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    manifest = {"relief":config, "provider":SOURCE, "inputSha256":sha,
                "nativeArcSeconds":15, "verticalReference":"EGM2008",
                "advisoryOnly":True, "tileCount":len(meters), "signedRangeMetres":[low,high]}
    (args.output/"provenance.json").write_text(json.dumps(manifest, indent=2)+"\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
