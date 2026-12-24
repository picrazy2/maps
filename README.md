# maps

Interactive maps, deployed to **maps.akguo.com** on Cloudflare Pages (auto-deploys from `main`).

## /london

Greater London with switchable, clickable boundary layers:

| Layer | Source |
|-------|--------|
| Greater London, boroughs | ONS Local Authority Districts, December 2024 (BGC) |
| Wards | ONS Wards, December 2024 (BGC) |
| Postcode areas / districts / sectors / units | Voronoi cells around OS Code-Point Open postcode centroids, clipped to land and dissolved upward. Approximate, not official boundaries. |
| Output Areas, LSOAs, MSOAs | ONS Census 2021 OAs, dissolved upward (they nest exactly); MSOA names from the [House of Commons Library](https://houseofcommonslibrary.github.io/msoanames/) |
| Residents | Census 2021 usual residents by Output Area, apportioned to other layers by area share |

Unit details (ward, constituency, LSOA and so on) come live from [postcodes.io](https://postcodes.io).
Place search uses Google Places Autocomplete (New) through `functions/london/api/places/*`, so
the key stays server-side.

Stack: no build step. `public/` is static (MapLibre GL from jsdelivr, OpenFreeMap basemaps,
Esri imagery for satellite); `functions/` are Pages Functions.

### Rebuilding the data

```bash
# inputs go in pipeline/raw/ (gitignored)
#  wards_london.geojson, lads_region.geojson   ONS ArcGIS FeatureServer queries (see build.py)
#  codepoint/                                  unzipped OS Code-Point Open (CSV)
#  oa_population.geojson                       Census 2021 OAs (London) with a `population` column
#  oa_2021_england.geojson                     ONS OA 2021 boundaries (for the OA → LSOA lookup)
#  msoa_names.csv                              HoCL MSOA names
python pipeline/build.py      # needs geopandas + shapely 2.1
bash pipeline/tiles.sh        # needs tippecanoe; writes public/london/data/
```

Tiles are static `z/x/y.pbf` directories rather than PMTiles because Pages doesn't serve byte
ranges. Missing tiles inside each tileset's bounds are written as empty files, so the map never
sees a 404.

## /tfl

Rail journeys from an Oyster card, snapped to OpenStreetMap track, with busier track drawn thicker.

| Data | Source | Where it lives |
|------|--------|----------------|
| Lines and stopping patterns | [TfL Unified API](https://api.tfl.gov.uk) `Line/{id}/Route/Sequence` | `public/tfl/data/network.json` (public) |
| Track geometry | OSM, via the Geofabrik England extract | `public/tfl/data/network.json` (public) |
| Journeys and route overrides | Oyster | KV `TFL`, public at `GET /tfl/api/journeys` |

Journeys are public to view but stay out of this repo. `public/tfl/routing.js` parses journeys,
infers routes and builds the totals in the browser, so nothing derived is stored. Touch-in and
touch-out pairs split a charged journey into the trains actually taken; each is routed over TfL
stopping patterns and ranked by how well it fits the touch times. Bus rows hold only a route number
and boarding time, so buses are listed but not mapped.

Editing a route needs Google sign-in through Cloudflare Access (`/tfl/owner`), with the email listed in
the `TFL_EDITOR_EMAILS` secret (comma-separated). The upload script uses `TFL_ADMIN_TOKEN`.
`https://maps.akguo.com/tfl/` must be in that project's Auth redirect URLs.

### Getting journeys

Oyster has no JSON API: `oyster.tfl.gov.uk` is server-rendered, so `pipeline/tfl/oyster_extract.js`
reads the journey table. History goes back eight weeks, so a run at least that often loses nothing.

The website session can't support unattended collection. It expired within about 10 idle minutes
when measured, and signing in again then needed the password. So:

```bash
npm run tfl -- --login   # opens Chrome, sign in by hand, then uploads
```

### Rebuilding the network

```bash
curl -LO --output-dir pipeline/raw/tfl https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf
cd pipeline/raw/tfl
osmium extract -b -1.15,50.95,0.95,52.1 england-latest.osm.pbf -o oyster_zone.osm.pbf
osmium tags-filter oyster_zone.osm.pbf w/railway=rail,subway,light_rail,tram,narrow_gauge r/route=train,subway,light_rail,tram -o rail.osm.pbf
python3 -m venv .venv && .venv/bin/pip install osmium shapely
cd ../../..
TFL_APP_KEY=... npm run tfl:network
```

## /airports

Every major airport sized by passengers, playable year by year from 1993: airports, cities or
countries; passengers, international, cargo or movements; plus OAG's monthly seat capacity.

Unlike the other maps this one has a build. The source is in `airports/` (Vite, React, Tailwind,
MapLibre) and the **built output is committed** to `public/airports/`, because Pages runs no build
step. After changing anything in `airports/`:

```bash
npm --prefix airports ci        # first time
npm run airports                # type-checks, then rewrites public/airports/
```

Commit both folders together. Don't edit `public/airports/` by hand: each build empties it.
`npm --prefix airports run dev` serves it with hot reload at `/airports/`.

Tokens, glass, sheet and pill styles come from `public/london/styles.css`, linked at runtime as
`/tfl` does, so a change there reaches this page without a rebuild. `airports/src/index.css` adds
what it lacks, and `airports/src/lib/theme.ts` holds the colours MapLibre draws with.

| Data (`airports/public/data/`) | Contents |
|------|--------|
| `dataset.json` | Annual series per airport, with the source of every figure |
| `seats.json` | OAG monthly scheduled seats |
| `countries.geojson`, `outlines.json` | Country polygons; OpenStreetMap airport footprints |

These are produced by the pipeline in [picrazy2/airports](https://github.com/picrazy2/airports),
which also documents every source. To refresh, copy its `public/data/` files here and rebuild.

## Local dev

```bash
printf "GOOGLE_MAPS_KEY=...\nTFL_ADMIN_TOKEN=...\n" > .dev.vars
npm run dev
```
