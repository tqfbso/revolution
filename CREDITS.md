# Credits

## Map data

The Kowloon map (`?map=kowloon`) is built from OpenStreetMap data: its coastline, streets,
park, pools and the footprints and heights of its buildings.

Map data © OpenStreetMap contributors, available under the Open Database Licence
(https://www.openstreetmap.org/copyright). The derived tables are in
`src/sim/kowloon-data.ts`, made by `tools/kowloon/osm2map.py`.

The Heartland map (`?map=heartland`, and the whole of Revolution: Heartland) is built from real
data of a Czech river town, renamed for the game:

- Buildings, roads, railway, water and land use: map data © OpenStreetMap contributors, by way
  of the Overture Maps Foundation, available under the Open Database Licence
  (https://www.openstreetmap.org/copyright, https://overturemaps.org).
- Heights: Terrain Tiles on AWS (https://registry.opendata.aws/terrain-tiles/), whose own
  sources are listed at https://github.com/tilezen/joerd/blob/master/docs/attribution.md.

The derived tables are in `src/sim/heartland-data.ts` and `src/client/heartland-view.ts`, made
by `tools/heartland/pull.py` and `tools/heartland/build.py`.

## The remaster's sound (`/remaster/`)

Its radio voices and some of its sounds, in `remaster/audio`, are those of The Velna (branch `v2`) and
were generated with ElevenLabs.

## Everything else

Models, textures, sounds and code are the project's own, made in code, or CC0.
