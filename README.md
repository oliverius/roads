# Roads

[![Open live demo](https://img.shields.io/badge/Open-Live_Demo-185fa5?style=for-the-badge)](https://oliverius.github.io/roads/)

A memory palace for routes. Trace a route on the map by clicking each junction, and its roads, junctions and your own landmarks become a list of places. Give each one a name and a vivid picture, then walk the route in your mind: the pictures tell you where to turn. It's for learning a route by heart, or for giving someone directions without a phone, both ways.

## How to use it

1. Search for a place, or move the map there.
2. **New** starts a route. Choose **Walk**, **Bicycle** or **Drive**: it decides which roads the route may use (footpaths, one-way streets).
3. **Trace**, then click where you start and each junction you pass, in order. Clicking it yourself is the first rehearsal, and the route is the one you actually take, not the shortest. **Undo click** takes back the last one.
4. **Add pin**, then click the map to mark a landmark: a shop, a statue, a tree. Drag a pin to move it.
5. Every road, junction and pin becomes a row: "Turn right at the roundabout onto Goslar Way". Rename it to what you call it, and write a note: the picture that will remind you.
6. Tick a row to light it up on the map. **Reverse** shows the way back: lefts become rights, and pins change sides.

The route list has three samples to look around: a walk from Big Ben past the London Eye, a bike ride from Big Ben to St Paul's, and a drive from Windsor Castle to Legoland. Change one and it becomes your own copy.

It works on a computer, an iPad or a phone (Safari 17.2 or later on iPad and iPhone). On a phone the route settings are in the ☰ menu.

## Your data

Routes are kept in the browser on your device; nothing is sent anywhere except the clicks needed to find the roads. **Export** saves your routes to a JSON file you can read, and **Import** brings them back, on the same device or another one.

## Maps and routes

Maps are © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Driving routes come from the [OSRM](https://project-osrm.org) demo server, and walking and cycling routes from [FOSSGIS](https://routing.openstreetmap.de), the servers behind openstreetmap.org's directions. Place search uses [Nominatim](https://nominatim.org). All of these are free services run for light use, which tracing a route by hand stays well within.

Maps can be out of date, and the route only knows what the map knows. On a bike or in a car, follow the road signs.

## Development

Plain ES modules, no build step and no packages. Serve `src/` with any static server (browsers refuse ES modules from `file://`), for example `py -m http.server 8010 --directory src`, and run the tests with `node --test "tests/*.test.js"`. Every push to `main` runs the tests and publishes `src/` to GitHub Pages.

## Licence

[MIT](LICENSE).
