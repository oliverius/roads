# roads

A memory palace for routes: trace a route on an OpenStreetMap map by clicking each junction, and its roads, junctions and your own pins become a list of loci, each with a label you can rename and a note for your memory image. Reverse shows the same route the other way (lefts become rights, pins change sides), for giving directions both ways. A tickbox highlights a locus on the map. A few routes, kept on the device, exportable as JSON, plus three samples that ship with the page.

**Browser only.** No build step, no packages. Python appears only as a local test server.

## Why it's shaped this way

- You click each junction yourself: tracing is the rehearsal, and the route is the one you actually take (preferred roundabouts), not the shortest. Each route is walked, cycled or driven (`profile`), since that decides which ways it may use (one-way streets, footpaths). OSRM only follows the road between consecutive clicks and names it.
- The JSON is meant to be read: one document, the same in localStorage and in an export. Nothing derivable is stored (reverse, compass points, pin order and sides are worked out on screen). `label: null` means "use `osmName`". Points are `{lat, lon}` everywhere.
- Pins are yours and steps are OSRM's, so they live apart: re-routing rebuilds steps (losing their labels and notes, after a confirm) but never touches pins.

## Layout

- `src/` is the site.
  - `Geo.js`: plane geometry on a local equirectangular projection (flat to well under a metre across a city): distance, bearing, signed turn angle, point along a line, and `locate` (distance along a line, and side: positive is right of travel).
  - `Steps.js`: `buildSteps(legs)` turns OSRM legs into alternating roads and junctions. A road is a run of one name across pieces and waypoints; a junction is where the name changes, except carrying straight on along the same name (on foot, crossings and short pavements often split a road), which merges back into one road. So does a named piece under 20 m with the same road either side: where a pavement or cycle track crosses a side street's mouth, OSM names the crossing after the side street. Mini-roundabouts are a single OSM node and OSRM reports them as plain turns, so they read as ordinary junctions. Roundabout rings (`roundabout`/`rotary` steps, and a `depart` that follows one, when a click landed on the ring) and unnamed pieces under 50 m are the junction's gap, not roads. The turn is measured from each road's heading 30 m either side of the junction (straight within 30°, U-turn from 150°), except that OSRM's own `uturn` wins: through a gap in a dual carriageway the first 30 m look like a turn. `itinerary` lays the route out in either direction, each pin after the road it is nearest.
  - `Store.js`: `{ version: 1, routes }` under `oliverius.roads`; `parseDocument` validates imports and stored data alike and says what is wrong. Routes from before `profile` existed read as `"car"`. `Settings` keeps small preferences under sub-keys (`oliverius.roads.help`, `oliverius.roads.last`, `oliverius.roads.colour`, `oliverius.roads.faded`), outside the document, so they aren't exported.
  - `Osrm.js`: driving uses OSRM's demo server (cars only); walking and cycling use FOSSGIS (routing.openstreetmap.de, the servers behind openstreetmap.org's directions), same API. Both are for light use. When driving or cycling (bikes keep to one-way streets too), each click after the first carries the bearing from the previous click (±90°), so it can't snap to the opposite carriageway; if that fails (a click on a roundabout's far side faces against its traffic), it retries without. On foot nothing is one-way, so no bearings.
  - Unnamed ways of 50 m or more (common on foot: park paths, pavements mapped apart from their road) show as "Unnamed path" (or road), with "No name on the map".
  - `views/MapView.js`: Leaflet with OSM tiles. Leaflet 1.9 is UMD, so it is a classic script and the global `L`, not an import-map module. The tiles are greyed with a CSS filter (`.faded` on `.map-side`, on by default, toggled by a button beside the colour button) and the route is a solid line on a white casing, so it reads over any background. Its colour is one of four presets (`ROUTE_COLOURS`, picked from a button on the map), none near the orange-red highlight; raster tiles can't drop detail, and a vector-tile map was judged too much for this.
  - `views/ListView.js`: the loci rows. Typing edits the route in place; the list is rebuilt only when rows change, so focus stays.
  - `samples.json`: three routes in the export format (on foot, by bike, by car), with labels, notes and pins, loaded as a JSON module. Made by tracing them through OSRM and writing the notes. They aren't saved: the first change to one (`adopt` in `app.js`, reached from every save) moves it into your routes with a new id and puts a fresh copy back among the samples.
  - `app.js`: state (routes, samples, current route, mode: view, trace or pin; reversed; ticks, which aren't saved) and wiring. Opens the last route used (a sample on first run) and shows the help dialog at startup until you tick "Don't show". Place search uses Nominatim.
  - `index.html` / `styles.css`: one page for every screen. On a wide screen `#menu` is `display: contents`, so its rows sit in the panel; at 700 px and below it becomes a menu that slides in from the burger, and everything else goes `inert` while it is open. `pointer: coarse` (phones and iPads) gets 40 px targets and 16 px inputs, so iOS doesn't zoom. Nothing relies on hover or right-click (iPad).
  - `vendor/leaflet/`: `leaflet.js` and `leaflet.css` 1.9.4 (marker images aren't used: pins are CSS).
- `tests/`: `node:test`. `fixtures/osrm-milton-keynes.json` is a real OSRM response with roundabouts, a U-turn and a waypoint on a service road.

## Checks

- `node --test "tests/*.test.js"`.
- Every push to `main` runs the tests and publishes `src/` to GitHub Pages (`.github/workflows/deploy-pages.yml`, the same as the sibling projects).
- Typecheck: tsc and `@types/leaflet` installed in a scratch folder, then from `src/`: `tsc -p jsconfig.json --typeRoots <scratch>/node_modules/@types --types leaflet --allowUmdGlobalAccess`, 0 errors expected.
- Locally: the VS Code task "Serve Roads", or `py -m http.server 8010 --directory src` (also in `.claude/launch.json`). It needs a server: browsers refuse ES modules from `file://`, and OSM tiles expect a Referer. Python's server lets browsers cache modules: reload hard after edits.
