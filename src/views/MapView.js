// @ts-check

/**
 * The map: OpenStreetMap tiles with the route, its highlighted loci and its pins drawn on top.
 * Leaflet 1.9 ships as a UMD script, so it is loaded with a classic script tag as the global `L`.
 */

/** @typedef {import("../Geo.js").Point} Point */
/** @typedef {import("../Store.js").Route} Route */

/**
 * The route colours to choose from: a few that stay clear of each other's job, none close to
 * the orange-red highlight. A free choice would let the route vanish into the map.
 */
export const ROUTE_COLOURS = {
  blue: { name: "Blue", value: "#378ADD" },
  purple: { name: "Purple", value: "#7B3FC4" },
  magenta: { name: "Magenta", value: "#C2185B" },
  black: { name: "Black", value: "#1F1F1D" },
};
/** @typedef {keyof typeof ROUTE_COLOURS} RouteColour */
const HIGHLIGHT_COLOUR = "#D85A30";

export class MapView {
  #map;
  #routeLayer;
  #highlightLayer;
  #waypointLayer;
  #pinLayer;
  /** @type {string} */
  routeColour = ROUTE_COLOURS.blue.value;

  /**
   * @param {HTMLElement} element
   * @param {{ onClick: (p: Point) => void, onPinMoved: (id: string, p: Point) => void }} handlers
   */
  constructor(element, handlers) {
    this.handlers = handlers;
    this.#map = L.map(element).setView([51.505, -0.09], 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · routes by <a href="https://project-osrm.org">OSRM</a> (walking and cycling via <a href="https://routing.openstreetmap.de">FOSSGIS</a>)',
    }).addTo(this.#map);
    this.#routeLayer = L.layerGroup().addTo(this.#map);
    this.#highlightLayer = L.layerGroup().addTo(this.#map);
    this.#waypointLayer = L.layerGroup().addTo(this.#map);
    this.#pinLayer = L.layerGroup().addTo(this.#map);
    this.#map.on("click", (e) => handlers.onClick({ lat: e.latlng.lat, lon: e.latlng.lng }));
    // Leaflet measures its box once; the layout can still settle after that, and phones resize it
    // when they rotate or show the keyboard.
    new ResizeObserver(() => this.#map.invalidateSize()).observe(element);
  }

  /**
   * @param {Route | null} route @param {Set<string>} ticked @param {boolean} tracing
   * @param {boolean} [showLine] false leaves the map's own road names readable underneath
   */
  render(route, ticked, tracing, showLine = true) {
    for (const layer of [this.#routeLayer, this.#highlightLayer, this.#waypointLayer, this.#pinLayer]) layer.clearLayers();
    this.#map.getContainer().classList.toggle("placing", tracing);
    if (!route) return;

    const whole = route.steps.flatMap((s) => (s.kind === "road" ? s.line : s.line ?? []));
    if (whole.length && showLine) {
      // A white casing under a solid line keeps the route readable over any background, water included.
      L.polyline(whole.map(latLng), { color: "#fff", weight: 10, opacity: 1, interactive: false }).addTo(this.#routeLayer);
      L.polyline(whole.map(latLng), { color: this.routeColour, weight: 6, opacity: 1, interactive: false }).addTo(this.#routeLayer);
    }

    for (const step of route.steps) {
      if (!ticked.has(step.id)) continue;
      if (step.line && step.line.length > 1) {
        L.polyline(step.line.map(latLng), { color: HIGHLIGHT_COLOUR, weight: 8, interactive: false }).addTo(this.#highlightLayer);
      } else {
        L.circleMarker(latLng(step.kind === "road" ? step.line[0] : step.at), { radius: 10, color: HIGHLIGHT_COLOUR, fillColor: HIGHLIGHT_COLOUR, fillOpacity: 1, interactive: false })
          .addTo(this.#highlightLayer);
      }
    }

    if (tracing) {
      route.waypoints.forEach((p, i) => {
        L.circleMarker(latLng(p), { radius: 6, color: "#185FA5", weight: 2, fillColor: "#fff", fillOpacity: 1, interactive: false })
          .bindTooltip(String(i + 1), { permanent: true, direction: "top", className: "waypoint-number" })
          .addTo(this.#waypointLayer);
      });
    }

    for (const pin of route.pins) {
      const icon = L.divIcon({ className: ticked.has(pin.id) ? "pin pin-ticked" : "pin", iconSize: [18, 18], iconAnchor: [9, 18] });
      const marker = L.marker(latLng(pin.at), { icon, draggable: true, keyboard: false }).addTo(this.#pinLayer);
      const label = document.createElement("span");
      label.textContent = pin.label || "Pin";
      marker.bindTooltip(label, { direction: "top", offset: [0, -16] });
      marker.on("dragend", () => {
        const at = marker.getLatLng();
        this.handlers.onPinMoved(pin.id, { lat: at.lat, lon: at.lng });
      });
    }
  }

  /** Frames the whole route, or its waypoints while it has no roads yet. @param {Route} route */
  fit(route) {
    const points = route.steps.length
      ? route.steps.flatMap((s) => (s.kind === "road" ? s.line : s.line ?? [s.at]))
      : route.waypoints;
    if (points.length > 1) this.#map.fitBounds(L.latLngBounds(points.map(latLng)), { padding: [30, 30] });
    else if (points.length === 1) this.#map.setView(latLng(points[0]), 16);
  }

  /** @param {Point} p */
  panTo(p) {
    this.#map.panTo(latLng(p));
  }

  /** @param {[number, number, number, number]} box south, north, west, east */
  showBox([south, north, west, east]) {
    this.#map.fitBounds([[south, west], [north, east]]);
  }
}

/** @param {Point} p @returns {[number, number]} */
function latLng(p) {
  return [p.lat, p.lon];
}
