"""Builds data/waters/poland-osm.csv from OpenStreetMap for the demo stand (T-34).

    python3 data/waters/osm/build_catalogue.py <tiles-dir> <voivodeships.geojson>

<tiles-dir> holds Overpass answers (JSON, `out center tags`) of this query for 4 x 4 tiles of the
bounding box of Poland (lat 49.0-55.0, lng 14.0-24.4):

    [out:json][timeout:120];
    nwr["natural"="water"]["water"~"^(lake|reservoir|oxbow|pond|river|canal)$"]
       ["name"]["wikidata"](<south>,<west>,<north>,<east>);
    out center tags;

Only waters with a Wikidata entry: the notable ones, not every named pond. The tiles also cover
the neighbours, so the voivodeship comes from the boundaries (point in polygon); a water outside
all of them is dropped. Data (c) OpenStreetMap contributors, ODbL.
"""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

TYPES = {
    "lake": "LAKE",
    "oxbow": "LAKE",
    "reservoir": "RESERVOIR",
    "pond": "POND",
    "river": "RIVER",
    "canal": "CANAL",
}
# Names of the demo waters (apps/api/prisma/demo-data.ts): a catalogue entry must not take them.
DEMO_NAMES = {"jezioro srebrne", "starorzecze narwi", "staw lipowy", "jezioro wąsosze", "staw głęboczek"}
# Businesses and nicknames rather than waters of a fishing catalogue.
EXCLUDED = {"wakeport kaniów", "gold", "koniec świata"}
PER_REGION = 18
# Well-known waters the demo shows (and the showcase organizations connect): always taken.
FEATURED = {
    "śniardwy", "mamry", "niegocin", "bełdany", "jezioro mikołajskie", "jeziorak", "wigry",
    "jezioro solińskie", "jezioro myczkowieckie", "jezioro rożnowskie", "jezioro czorsztyńskie",
    "jezioro wdzydze", "jezioro charzykowskie", "jezioro raduńskie", "jezioro żarnowieckie",
    "gopło", "zalew zegrzyński", "jezioro zegrzyńskie", "zbiornik sulejowski", "jezioro turawskie",
    "jezioro nyskie", "jezioro otmuchowskie", "zalew chańcza", "jezioro goczałkowickie",
    "jezioro żywieckie", "jezioro bystrzyckie", "jezioro pszczewskie", "jezioro lednica",
    "jezioro miedwie", "jezioro drawsko", "jezioro łebsko", "jezioro gardno", "jezioro dąbie",
    "jezioro białe", "jezioro firlej", "zalew zemborzycki", "jezioro jeziorsko",
    # As named in OpenStreetMap.
    "wdzydze", "gołuń", "jezioro karsińskie", "zalew soliński", "jezioro myczkowskie",
    "zalew sulejowski", "jeziorsko", "chańcza",
}


def rings(geometry):
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    return [polygon[0] for polygon in polygons]


def inside(lng, lat, ring):
    hit = False
    j = len(ring) - 1
    for i, (x, y) in enumerate(ring):
        xj, yj = ring[j]
        if (y > lat) != (yj > lat) and lng < (xj - x) * (lat - y) / (yj - y) + x:
            hit = not hit
        j = i
    return hit


def region_of(lng, lat, voivodeships):
    for name, outlines in voivodeships:
        if any(inside(lng, lat, ring) for ring in outlines):
            return name
    return None


def rank(water):
    """Featured waters first; then a Polish Wikipedia article, a relation (a big multipolygon
    lake rather than a pond way), lakes and reservoirs before the rest."""
    return (
        water["name"].lower() not in FEATURED,
        not water["wikipedia"].startswith("pl:"),
        not water["sourceRef"].startswith("relation/"),
        water["type"] not in ("LAKE", "RESERVOIR"),
        water["name"],
    )


def main(tiles_dir, geojson_path, out_path):
    boundaries = json.loads(Path(geojson_path).read_text(encoding="utf-8"))
    voivodeships = [(f["properties"]["nazwa"], rings(f["geometry"])) for f in boundaries["features"]]

    seen = {}
    for tile in sorted(Path(tiles_dir).glob("t_*.json")):
        for element in json.loads(tile.read_text(encoding="utf-8"))["elements"]:
            seen[(element["type"], element["id"])] = element

    by_region = defaultdict(dict)
    for (kind, osm_id), element in seen.items():
        tags = element.get("tags", {})
        center = element.get("center") or {"lat": element.get("lat"), "lon": element.get("lon")}
        if center["lat"] is None:
            continue
        name = tags["name"].strip()
        region = region_of(center["lon"], center["lat"], voivodeships)
        if region is None or name.lower() in DEMO_NAMES | EXCLUDED or len(name) > 200:
            continue
        water = {
            "sourceRef": f"{kind}/{osm_id}",
            "name": name,
            "type": TYPES[tags["water"]],
            "region": region,
            "lat": round(center["lat"], 5),
            "lng": round(center["lon"], 5),
            "wikipedia": tags.get("wikipedia", ""),
        }
        # One entry per name in a voivodeship: a river or a big lake is split into many polygons.
        current = by_region[region].get(name.lower())
        if current is None or rank(water) < rank(current):
            by_region[region][name.lower()] = water

    rows = []
    for region in sorted(by_region):
        chosen = sorted(by_region[region].values(), key=rank)[:PER_REGION]
        rows.extend(sorted(chosen, key=lambda water: water["name"]))

    with open(out_path, "w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(
            ["source", "sourceRef", "name", "type", "region", "externalOwnerName", "externalInfoUrl", "lat", "lng", "geocodeQuery"]
        )
        for water in rows:
            writer.writerow(
                [
                    "OSM",
                    water["sourceRef"],
                    water["name"],
                    water["type"],
                    water["region"],
                    "",
                    f"https://www.openstreetmap.org/{water['sourceRef']}",
                    water["lat"],
                    water["lng"],
                    "",
                ]
            )

    counts = {region: min(len(waters), PER_REGION) for region, waters in sorted(by_region.items())}
    print(f"{len(rows)} waters from {len(seen)} OSM elements: {counts}", file=sys.stderr)


if __name__ == "__main__":
    tiles, geojson = sys.argv[1:3]
    main(tiles, geojson, Path(__file__).resolve().parents[1] / "poland-osm.csv")
