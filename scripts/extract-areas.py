"""Extract the two preview corridors from the pinned public Geofabrik PBF."""
import hashlib
import json
import sys
from pathlib import Path

import osmium as o
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize

# POI and road windows, not a claim of complete coverage of either park.
WINDOWS = {
    2971358: ("khao-yai", (101.33, 14.20, 101.48, 14.55), {5518427849, 12995260638}),
    5625486: ("doi-inthanon", (98.45, 18.43, 98.68, 18.61), {301529434, 1287201435, 1402029650, 11729404245}),
}
ROADS = {"primary", "secondary", "tertiary", "service", "unclassified", "residential",
         "primary_link", "secondary_link", "tertiary_link"}
TAGS = [("amenity", "toilets"), ("amenity", "marketplace"), ("tourism", "viewpoint"),
        ("shop", "farm"), ("shop", "greengrocer"), ("barrier", "toll_booth")]
LICENSE = "ODbL-1.0"


def inside(bounds, x, y):
    return bounds[0] < x < bounds[2] and bounds[1] < y < bounds[3]


def scan(path):
    with open(path, "rb") as file:
        if hashlib.file_digest(file, "md5").hexdigest() != "50efe264430d76a8c6d2bba3247dca74":
            raise ValueError("Expected thailand-261230.osm.pbf")
    relations = {r.id: [(m.ref, m.role) for m in r.members]
                 for r in o.FileProcessor(path, o.osm.RELATION).with_filter(o.filter.IdFilter(list(WINDOWS)))}
    ids = {i for members in relations.values() for i, _ in members}
    nodes, ways, boundaries, rules = [], [], {}, {}
    for n in o.FileProcessor(path, o.osm.NODE).with_filter(o.filter.TagFilter(*TAGS)):
        if any(inside(box, n.lon, n.lat) for _, box, _ in WINDOWS.values()):
            nodes.append((n.id, n.lon, n.lat, dict(n.tags)))
    stream = o.FileProcessor(path).with_locations("sparse_mem_array").with_filter(o.filter.EntityFilter(o.osm.WAY))
    for w in stream:
        if w.id in ids:
            boundaries[w.id] = [(n.lon, n.lat) for n in w.nodes]
        if len(w.nodes) and w.nodes[0].location.valid() and any(
                inside(box, w.nodes[0].lon, w.nodes[0].lat) for _, box, _ in WINDOWS.values()):
            ways.append((w.id, [(n.ref, n.lon, n.lat) for n in w.nodes], dict(w.tags)))
    for r in o.FileProcessor(path, o.osm.RELATION).with_filter(o.filter.TagFilter(("type", "restriction"))):
        rules[r.id] = ([(m.ref, m.type, m.role) for m in r.members], dict(r.tags))
    return relations, boundaries, nodes, ways, rules


def names(tags):
    primary = tags.get("name", "")
    return {"th": tags.get("name:th") or primary or tags.get("name:en", ""),
            "en": tags.get("name:en") or primary or tags.get("name:th", "")}


def generate(rid, relations, boundaries, nodes, ways, rules):
    slug, box, gates = WINDOWS[rid]
    name = names({"name": "อุทยานแห่งชาติ" + ("เขาใหญ่" if rid == 2971358 else "ดอยอินทนนท์"),
                  "name:en": ("Khao Yai" if rid == 2971358 else "Doi Inthanon") + " National Park"})

    def rings(role):
        return [list(p.exterior.coords) for p in polygonize(
            [boundaries[i] for i, r in relations[rid] if r == role])]

    outer, = rings("outer")
    holes = rings("inner")
    park = Polygon(outer, holes)
    if not park.is_valid:
        raise ValueError("invalid boundary")
    park_id = f"r{rid}"
    edges, turns, pins, refs, access = [], [], [], {}, {}

    def add_pin(key, point, tags, kind=None, entry=None):
        category = ("park" if kind else "toilet" if tags.get("amenity") == "toilets" else
                    "viewpoint" if tags.get("tourism") == "viewpoint" else
                    "shops" if tags.get("amenity") == "marketplace" or tags.get("shop") in
                    ("farm", "greengrocer") else None)
        if not category or not inside(box, *point):
            return
        pins.append(dict(id=key, name=name if kind == "crossing" else names(tags),
                         category=category, point=point, access=entry, hours=tags.get("opening_hours"),
                         fee=tags.get("charge") or tags.get("fee"), closed=False,
                         source=key.split("-")[0], license=LICENSE,
                         **({"kind": kind, "parkId": park_id} if kind else {})))

    for i, path, tags in ways:
        if len(path) < 2 or not all(inside(box, x, y) for _, x, y in path):
            continue
        coords = [(x, y) for _, x, y in path]
        if path[0] == path[-1] and len(path) >= 4:
            add_pin(f"w{i}", Polygon(coords).representative_point().coords[0], tags)
        if tags.get("highway") not in ROADS:
            continue
        motor = next((tags[k] for k in ("motorcar", "motor_vehicle", "vehicle", "access") if k in tags), "yes")
        if motor not in ("yes", "permissive", "designated", "destination", "customers"):
            continue
        direction = tags.get("oneway", "yes" if tags.get("junction") == "roundabout" else "no")
        if direction not in ("yes", "1", "true", "-1", "no", "0", "false"):
            continue
        if direction == "-1":
            coords.reverse()
        edge = f"w{i}"
        edges.append(dict(id=edge, path=coords, oneway=direction in ("yes", "1", "true", "-1")))
        refs[i] = {j: (x, y) for j, x, y in path}
        for j, x, y in path:
            access.setdefault(j, dict(id=f"n{j}", edge=edge, point=(x, y)))
        if tags["highway"] in ("primary", "secondary", "tertiary"):
            line = LineString(coords)
            if line.crosses(park):
                points = line.intersection(park.boundary)
                for index, p in enumerate(sorted(getattr(points, "geoms", [points]), key=line.project)):
                    key = f"{edge}-{park_id}-{index}"
                    add_pin(key, p.coords[0], {}, "crossing", dict(id=key, edge=edge, point=p.coords[0]))
    for j, x, y, tags in nodes:
        add_pin(f"n{j}", (x, y), tags, "gate" if j in gates else None, access.get(j))
    for i, (members, tags) in rules.items():
        parts = {role: ref for ref, _, role in members}
        if parts.get("from") in refs and parts.get("to") in refs:
            via = refs[parts["from"]][parts["via"]]
            turns.append({"id": f"r{i}", "from": f"w{parts['from']}", "to": f"w{parts['to']}",
                          "via": via, "rule": tags["restriction"]})
    a, b, c, d = park.bounds
    area = dict(id=slug, version="osm-261230", name=name, source="Geofabrik Thailand 2026-12-30",
                checked="2026-12-31", license=LICENSE, bounds=[min(a, box[0]), min(b, box[1]),
                max(c, box[2]), max(d, box[3])], parks=[dict(id=park_id, name=name, polygon=[outer, *holes])],
                pins=pins, edges=edges, restrictions=turns)
    Path("data", slug+".json").write_text(json.dumps(area, ensure_ascii=False, separators=(",", ":"))+"\n",
                                         encoding="utf8", newline="\n")


if __name__ == "__main__":
    data = scan(sys.argv[1])
    for relation in WINDOWS:
        generate(relation, *data)
