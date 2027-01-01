"""Extract the preview corridors from the pinned public Geofabrik PBF."""
import hashlib
import json
import sys
from pathlib import Path

import osmium as o
from shapely.geometry import GeometryCollection, LineString, Point, Polygon
from shapely.ops import polygonize

# POI and road windows, not a claim of complete coverage of either park.
WINDOWS = {
    2971358: ("khao-yai", (101.33, 14.20, 101.48, 14.55), {5518427849, 12995260638}),
    5625486: ("doi-inthanon", (98.45, 18.43, 98.68, 18.61), {301529434, 1287201435, 1402029650, 11729404245}),
    2969526: ("hat-noppharat-thara-mu-ko-phi-phi", (98.73,7.67,98.86,8.09), set()),
    3277604: ("khao-laem-ya-mu-ko-samet", (101.39,12.51,101.49,12.64), {303342469, 1802675337}),
    5625532: ("khao-khitchakut", (102.08,12.79,102.21,12.93), set()),
    5944548: ("doi-suthep-pui", (98.84,18.75,98.95,18.92), set()),
    6009652: ("khlong-lan", (99.22,16.06,99.34,16.21), set()),
    12095603: ("khao-sok", (98.49,8.85,98.85,9.01), {6386698872}),
    12124530: ("erawan", (99.07,14.32,99.19,14.43), {301224692}),
    -920174697: ("bua-tong-nam-phu-chet-si", (99.04,19.035,99.13,19.11), set()),
}
# Negative keys refer to standalone OSM ways instead of relations.
PARK_NAMES = {
    2971358: ("เขาใหญ่", "Khao Yai"),
    5625486: ("ดอยอินทนนท์", "Doi Inthanon"),
    2969526: ("หาดนพรัตน์ธารา–หมู่เกาะพีพี", "Hat Noppharat Thara–Mu Ko Phi Phi"),
    3277604: ("เขาแหลมหญ้า–หมู่เกาะเสม็ด", "Khao Laem Ya–Mu Ko Samet"),
    5625532: ("เขาคิชฌกูฏ", "Khao Khitchakut"),
    5944548: ("ดอยสุเทพ–ปุย", "Doi Suthep–Pui"),
    6009652: ("คลองลาน", "Khlong Lan"),
    12095603: ("เขาสก", "Khao Sok"),
    12124530: ("เอราวัณ", "Erawan"),
    -920174697: ("น้ำตกบัวตอง–น้ำพุเจ็ดสี", "Bua Tong Waterfall–Nam Phu Chet Si"),
}
# Named sights use the existing camera layer. Preserve the actual place name.
LANDMARKS = {
    1612877643: "Bua Tong Waterfall", 2622883289: "Nam Phu Chet Si", 8223548656: "Wang Tong Waterfall",
    1595547758: "Huay Kaew Waterfall", 1638690882: "Mae Sa Waterfall", 2082718893: "Doi Suthep",
    2082739154: "Doi Pui", 10083790350: "Mon Tha Than Waterfall", 14055729876: "Pha Lat Waterfall",
    1641043583: "Mae Yai Waterfall", 11518696958: "Wing Hin Waterfall",
    2509420743: "Erawan Waterfall", 1036624955: "Level 7 Phu Pha Erawan",
    5414408821: "Khlong Lan Waterfall", 11243531703: "Khlong Nam Lai Waterfall",
    3077759893: "Roi Phraputthabat Khao Khitchakut", 3809900662: "Khao Phrabat",
    8714202499: "Krathing Waterfall Level 1", 8714202584: "Krathing Waterfall Level 9",
    14122781890: "Khlong Phaibun Waterfall",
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
                 for r in o.FileProcessor(path, o.osm.RELATION).with_filter(o.filter.IdFilter([i for i in WINDOWS if i>0]))}
    relations.update({i: [(-i, "outer")] for i in WINDOWS if i < 0})
    ids = {i for members in relations.values() for i, _ in members}
    nodes, ways, boundaries, rules = [], [], {}, {}
    for n in o.FileProcessor(path, o.osm.NODE).with_filter(o.filter.TagFilter(*TAGS)):
        if any(inside(box, n.lon, n.lat) for _, box, _ in WINDOWS.values()):
            nodes.append((n.id, n.lon, n.lat, dict(n.tags)))
    for n in o.FileProcessor(path, o.osm.NODE).with_filter(o.filter.IdFilter(list(LANDMARKS))):
        nodes.append((n.id, n.lon, n.lat, dict(n.tags)))
    stream = o.FileProcessor(path).with_locations("sparse_mem_array").with_filter(o.filter.EntityFilter(o.osm.WAY))
    for w in stream:
        if w.id in ids:
            boundaries[w.id] = [(n.lon, n.lat) for n in w.nodes]
        if w.tags.get("highway") not in ROADS and not any(w.tags.get(k) == v for k, v in TAGS):
            continue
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
    th, en = PARK_NAMES[rid]
    name = {"th": "อุทยานแห่งชาติ" + th, "en": en + " National Park"} if rid > 0 else {"th": th, "en": en}

    def rings(role):
        lines = [boundaries[i] for i, r in relations[rid] if r == role]
        result = [Polygon(p.exterior) for p in polygonize(lines)]
        if sum(len(p.exterior.coords)-1 for p in result) != sum(len(line)-1 for line in lines):
            raise ValueError(f"Incomplete {role} boundary in {slug}")
        return result

    outers, holes = rings("outer"), rings("inner")
    parks = []
    for index, outer in enumerate(outers):
        inner = [hole for hole in holes if outer.contains(hole)]
        park = Polygon(outer.exterior, [hole.exterior for hole in inner])
        if not park.is_valid:
            raise ValueError(f"invalid boundary in {slug}")
        key = f"r{rid}" if rid > 0 else f"w{-rid}"
        parks.append((key if not index else f"{key}-{index}", park))
    if not parks or sum(len(p.interiors) for _, p in parks) != len(holes):
        raise ValueError(f"unmatched rings in {slug}")
    park_id = parks[0][0]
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
            for park_id, park in parks:
                if line.crosses(park):
                    points = line.intersection(park.boundary)
                    for index, p in enumerate(sorted(getattr(points, "geoms", [points]), key=line.project)):
                        key = f"{edge}-{park_id}-{index}"
                        add_pin(key, p.coords[0], {}, "crossing", dict(id=key, edge=edge, point=p.coords[0]))
    for j, x, y, tags in nodes:
        if j in LANDMARKS:
            tags = {**tags, "tourism": "viewpoint", "name:en": LANDMARKS[j]}
        if j == 5414408821:
            tags["name:th"] = "น้ำตกคลองลาน"
        if j in gates:
            park_id = min(parks, key=lambda pair: pair[1].distance(Point(x,y)))[0]
        add_pin(f"n{j}", (x, y), tags, "gate" if j in gates else None, access.get(j))
    for i, (members, tags) in rules.items():
        parts = {role: ref for ref, _, role in members}
        # This schema represents a single shared via node only.
        if (len(members) == 3 and ("via", "n") in {(role, typ) for _, typ, role in members}
                and "restriction" in tags and parts.get("via") in refs.get(parts.get("from"), {})
                and parts["via"] in refs.get(parts.get("to"), {})):
            via = refs[parts["from"]][parts["via"]]
            turns.append({"id": f"r{i}", "from": f"w{parts['from']}", "to": f"w{parts['to']}",
                          "via": via, "rule": tags["restriction"]})
    a, b, c, d = GeometryCollection([p for _, p in parks]).bounds
    area = dict(id=slug, version="osm-261230", name=name, source="Geofabrik Thailand 2026-12-30",
                checked="2026-12-31" if rid in (2971358, 5625486) else "2027-01-01", license=LICENSE, bounds=[min(a, box[0]), min(b, box[1]),
                max(c, box[2]), max(d, box[3])], parks=[
                    dict(id=key, name=name, polygon=[list(r.coords) for r in [p.exterior, *p.interiors]])
                    for key, p in parks],
                pins=pins, edges=edges, restrictions=turns)
    Path("data", slug+".json").write_text(json.dumps(area, ensure_ascii=False, separators=(",", ":"))+"\n",
                                         encoding="utf8", newline="\n")


if __name__ == "__main__":
    data = scan(sys.argv[1])
    for relation in WINDOWS:
        generate(relation, *data)
