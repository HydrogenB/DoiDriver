# Map data and offline assets

| Resource | Interactive display | Persistent cache | Media and trip archives |
|---|---|---|---|
| [OSM standard raster tiles](https://operations.osmfoundation.org/policies/tiles/) | Online only, with [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Preserve normal HTTP caching and browser identification. Verify native app identification on each platform before release. | Never put these images in Cache Storage, IndexedDB or an offline package. Hide the layer offline. | Exclude from captures, video, preparation and ZIP. Use a separate rendering surface. |
| [Mapzen terrain on AWS](https://registry.opendata.aws/terrain-tiles/) | Terrarium PNG at up to z14, rendered by MapLibre as relief and hillshade. Include [source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). | Store only requested tiles fully inside 96–107°E, 4–22°N. This window covers Thailand and adjoining terrain. The [global sources](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) SRTM and GMTED2010 (USGS) and ETOPO1 (NOAA) are identified as public domain in the linked attribution notes. Reassess before expanding the region or changing data versions. | Render relief locally from the permitted window only. Carry terrainAttribution on the output. Do not include tiles in ZIP. |
| Local GPS, profile, UI and generated grid | Draw locally. Terrain is a separately labelled estimate and never populates recorded GPS altitude. | User trip storage stays independent. | Render using the selected local snapshot. |
| Noto Sans Latin and Noto Sans Thai variable subsets | Embedded via Fontsource with SIL Open Font Licenses under /vendor. | Bundle and cache with the app. | Render text locally. Preserve licenses on font redistribution. |

## Offline contract

The build inventories every shell asset and the area manifest, including the EGM96 grid, recorder core, MapLibre, fonts and /media.js (encode and probe). The browser worker verifies SHA-256 before committing each asset. An unsuccessful release is discarded. Normal service worker activation waits for all tabs using the prior release to close. A missing shell asset returns 503 to prevent fetching a different version. Capacitor uses its installed files and checks their hashes directly. Offline readiness refers to the app shell. It does not assert terrain availability, codec support or routing coverage.

The terrain store uses separate IndexedDB storage on both platforms with a 160 MiB byte budget and 32 MiB free-space reserve where quota estimates are available. Oldest stored tiles leave first. Offline, the map draws road geometry from installed area packs at zoom 10 and above. The replay reads local elevation and area geometry only. Outside coverage the route remains visible without those layers. The OS can still evict origin storage. A manual map view can expose its area to AWS and OSM. Do not open the interactive map on imported coordinates automatically.

For local rendering, await prepareCache() from src/map/cache.ts to refresh the key index. Call coverage({west,east,south,north,zoom}) for each camera footprint and zoom, including any required tile margin. Split very large scans (truncated after 4096 checks) or antimeridian crossings. The index can go stale across tabs. Read each needed tile via readTerrain(z,x,y) and handle missing data before rendering. These lookups never download a map tile. Use terrainAttribution as the source credit. Missing relief requires a user-approved plain preview before export. Only the live interactive map may use terrainRequest. A raster or DEM provides no evidence of road graph coverage.

## Pilot area data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The JSON databases under `data/` and the derived area downloads are available under
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The repository's software
license covers the code separately. Download metadata links each pack to the
[Thailand extract from Geofabrik](https://download.geofabrik.de/asia/thailand.html).
No OSM raster tiles, contributor metadata, GPS logs or account data are included.

### Reproduction

Use Python 3.12, osmium 4.4.0 and Shapely 2.2.0. Obtain the archived
`thailand-261230.osm.pbf` (2026-12-30, MD5 `50efe264430d76a8c6d2bba3247dca74`)
from the provider or a retained copy. Keep it outside Git. Newer daily
extracts require a new version and review.

```sh
python -m pip install osmium==4.4.0 shapely==2.2.0
python scripts/extract-areas.py /path/to/thailand-261230.osm.pbf
npm ci
npm run build
node --import tsx --test test/areas.test.js
```

The two original areas were checked on 2026-12-31 and eight additions on 2027-01-01. Checks cover extraction, schema and data links. All ten remain **previews** pending independent field review. Pin counts include road crossings, which are hidden on the map.

| OSM boundary | POI and road window (west, south, east, north) | Pins | Ways |
| --- | --- | ---: | ---: |
| [Khao Yai](https://www.openstreetmap.org/relation/2971358) | 101.33, 14.20, 101.48, 14.55 | 28 | 1450 |
| [Doi Inthanon](https://www.openstreetmap.org/relation/5625486) | 98.45, 18.43, 98.68, 18.61 | 69 | 723 |
| [Hat Noppharat Thara–Mu Ko Phi Phi National Park](https://www.openstreetmap.org/relation/2969526) | 98.73, 7.67, 98.86, 8.09 | 120 | 1220 |
| [Khao Laem Ya–Mu Ko Samet National Park](https://www.openstreetmap.org/relation/3277604) | 101.39, 12.51, 101.49, 12.64 | 35 | 807 |
| [Khao Khitchakut National Park](https://www.openstreetmap.org/relation/5625532) | 102.08, 12.79, 102.21, 12.93 | 7 | 375 |
| [Doi Suthep–Pui National Park](https://www.openstreetmap.org/relation/5944548) | 98.84, 18.75, 98.95, 18.92 | 151 | 2076 |
| [Khlong Lan National Park](https://www.openstreetmap.org/relation/6009652) | 99.22, 16.06, 99.34, 16.21 | 20 | 450 |
| [Khao Sok National Park](https://www.openstreetmap.org/relation/12095603) | 98.49, 8.85, 98.85, 9.01 | 35 | 499 |
| [Erawan National Park](https://www.openstreetmap.org/relation/12124530) | 99.07, 14.32, 99.19, 14.43 | 22 | 196 |
| [Bua Tong Waterfall–Nam Phu Chet Si](https://www.openstreetmap.org/way/920174697) | 99.04, 19.035, 99.13, 19.11 | 6 | 65 |

Each pack includes the full mapped boundary and interior rings. OSM marks
Doi Inthanon and Bua Tong approximate. The latter uses a standalone OSM way and a neutral place name. Separate outer rings are handled individually. Selected named attractions share the camera layer. Polygon POIs use an interior representative point.
IDs prefixed n, w and r refer to OSM nodes, ways and relations. Derived road
crossings join the way and relation IDs with their order along the way.
The selected checkpoint nodes on approach roads are candidates. Crossings
represent geometric intersections only. Unknown hours, fees and entrances
are null. A false closed flag means no confirmed closure. POIs inherit
the pack date and version. Only explicit shared road nodes and computed
crossings get access coordinates. No access is guessed from proximity.

Roads are selected whole ways within each window. Consecutive coordinates
are segments, in traversal order when oneway is true and reversible otherwise.
Turn rules reference from/to ways and a shared via node. Coverage excludes
roads cut by the window, complex conditional access and via-way routing.
Do not use these samples for navigation. Map images are separate.

### Release and device behavior

Ordinary builds always emit previews, ignoring channel claims in submitted
data. Invalid records are quarantined by ID and reason. The build stops if any
are present. Run the release step only from a trusted checkout under maintainer
control. Read the linked Issue and PR, check source rights, names, car entrances,
fee and schedule evidence. Record the authenticated reviewer, author, UTC time,
decision, current base version, new version and linked IDs. Record a reason
for rejection or rollback. Never take review credentials from the contributor.

For a controlled release, the maintainer calls `buildAreas(approvals)` from
`scripts/build-areas.mjs` in place of the default preview build step. Each
entry keyed by area ID contains the current ledger state, trusted reviewer
allowlist and change described in `test/areas.test.js`. Bind change.digest to
the SHA-256 from the candidate manifest. Seed the trusted ledger with the
original preview's version, digest, empty history and a unique 64-hex revision.
Set change.baseRevision to the latest ledger revision. Retain the entire returned
state after every decision. A rollback must match the original preview digest.
Serialize publication against the
latest ledger on a protected branch, run `reviewChange` and retain its returned
history including rejections. A stale base must be reviewed again.
A rollback requires the earlier source and a new linked review. The helper
checks supplied records locally and cannot authenticate GitHub identities
or enforce repository permissions. No release ledger or legacy approvals
are bundled with these pilots.

The versioned app bundle includes both pilot packs. The app seeds local storage
automatically on startup without requesting GPS or downloading extra files. The device validates bytes, SHA-256, metadata, geometry
and references before a single IndexedDB transaction switches the active
version. A previous slot supports local rollback. Trip snapshots retain
immutable digest references, including in the native recorder's SQLite
trip row. Foreground map code uses `installedAreas(tripId)` while recording
and `installedAreas()` otherwise. Refresh on `areas-changed`. Older pack
bytes remain available for pinned trips until browser storage is cleared
or evicted. No network request includes trip data.

## Source licenses and point proposals

The [MIT license](../LICENSE) covers DoiDriver application source. Third-party
software retains its own terms. The build copies MapLibre GL JS (BSD-3-Clause)
and both Noto font notices to `dist/vendor/`. The language boundary uses
[Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) public
domain data. The [NGA EGM96 grid](https://github.com/OSGeo/PROJ-data/blob/master/us_nga/us_nga_README.txt)
is public domain. See the [README](../README.md) for extraction and precision.
Pilot databases use ODbL as described above. Interactive tile policies apply
separately.

Use the [public point change form](../.github/ISSUE_TEMPLATE/poi.yml) in
GitHub Issues to propose an addition, correction or closure. Include the
public point name, category, coordinates, proposed change, source and date.
Include entrance, fee or hours evidence where relevant. Remove private GPS
tracks and account information. Link the issue in the data PR and identify
the base version. A submission does not update installed packs.

After `npm run build`, inspect `dist/areas/manifest.json`. Compare each
pack's id, version, channel, checked date, bytes and sha256 against the
reviewed release record. On Windows use `Get-FileHash -Algorithm SHA256`
on the file under dist named by the manifest path. Compare the hex digest
case-insensitively. Check the installed versions in the doidriver-areas IndexedDB slots store. A matching digest alone cannot establish field accuracy.
