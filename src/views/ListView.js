// @ts-check
import { compass } from "../Geo.js";
import { itinerary } from "../Steps.js";

/**
 * The loci, in walking order: start, then roads, junctions and pins, then arrival. Each locus
 * has a tickbox (highlight it on the map), a label you can rename it to, and an image note.
 * Typing changes the route in place; the list is rebuilt only when its rows change, so the
 * field being typed in keeps focus.
 */

/** @typedef {import("../Store.js").Route} Route */
/** @typedef {import("../Steps.js").Step} Step */
/** @typedef {import("../Steps.js").Pin} Pin */
/** @typedef {import("../Steps.js").Turn} Turn */
/** @typedef {import("../Geo.js").Point} Point */

/**
 * @typedef {{
 *   onTick: (id: string, on: boolean) => void,
 *   onEdit: () => void,
 *   onDeletePin: (id: string) => void,
 *   onFocus: (p: Point) => void,
 * }} Handlers
 */

const TURN_TEXT = { left: "Turn left", right: "Turn right", straight: "Straight on", uturn: "U-turn" };
const TURN_ICON = { left: "↰", right: "↱", straight: "↑", uturn: "↶" };
const ROAD_ICON = "━";
const PIN_ICON = "●";

export class ListView {
  #element;
  #handlers;

  /** @param {HTMLElement} element @param {Handlers} handlers */
  constructor(element, handlers) {
    this.#element = element;
    this.#handlers = handlers;
    // A wider or narrower list wraps the names differently.
    let width = 0;
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      this.#fitLabels();
    }).observe(element);
  }

  #fitLabels() {
    for (const label of this.#element.querySelectorAll("textarea.label")) fitHeight(/** @type {HTMLTextAreaElement} */ (label));
  }

  /** @param {Route | null} route @param {boolean} reversed @param {Set<string>} ticked */
  render(route, reversed, ticked) {
    this.#element.replaceChildren();
    if (!route) {
      this.#element.append(el("p", { className: "empty" }, "Create a route, then click along it on the map, one click per junction."));
      return;
    }
    if (!route.steps.length) {
      this.#element.append(el("p", { className: "empty" }, route.waypoints.length
        ? "Click the next junction along your route."
        : "Click where the route starts, then each junction you pass, in order."));
      return;
    }

    const way = route.profile === "car" ? "road" : "path";
    const rows = itinerary(route.steps, route.pins, reversed);
    const firstRoad = rows.find((r) => r.type === "road");
    const lastRoad = [...rows].reverse().find((r) => r.type === "road");
    if (firstRoad?.type === "road") this.#element.append(endRow("Start", firstRoad.road, way));
    for (const row of rows) {
      if (row.type === "road") {
        const { road, headingDeg } = row;
        this.#element.append(this.#locus(road, ROAD_ICON, road.osmName || `Unnamed ${way}`,
          // Once renamed, the map's name moves down here: a tooltip never shows on a touch screen.
          `${road.osmName ? (road.label ? `${road.osmName} · ` : "") : "No name on the map · "}${formatDistance(road.distanceM)} · heading ${compass(headingDeg)}`, road.line[0], ticked));
      } else if (row.type === "junction") {
        const { junction, turn, onto } = row;
        const what = `${TURN_TEXT[turn]}${junction.roundabout ? " at the roundabout" : ""} onto ${onto.label ?? (onto.osmName || `an unnamed ${way}`)}`;
        this.#element.append(this.#locus(junction, TURN_ICON[turn], what, junction.label ? what : "Junction", junction.at, ticked));
      } else {
        const { pin, side } = row;
        this.#element.append(this.#locus(pin, PIN_ICON, "Pin", `On your ${side}`, pin.at, ticked));
      }
    }
    if (lastRoad?.type === "road") this.#element.append(endRow("Arrive", lastRoad.road, way));
    this.#fitLabels();
  }

  /**
   * @param {Step | Pin} item @param {string} icon a glyph @param {string} placeholder label shown until renamed
   * @param {string} meta @param {Point} at @param {Set<string>} ticked
   */
  #locus(item, icon, placeholder, meta, at, ticked) {
    const isPin = !("kind" in item);
    const tick = el("input", { type: "checkbox", checked: ticked.has(item.id), ariaLabel: "Highlight on the map" });
    tick.addEventListener("change", () => this.#handlers.onTick(item.id, tick.checked));

    // A text area, so a long name wraps instead of being cut off; it is still one line of text.
    const label = el("textarea", { className: "label", rows: 1, value: item.label ?? "", placeholder, title: placeholder });
    label.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        label.blur();
      }
    });
    label.addEventListener("input", () => {
      if (label.value.includes("\n")) label.value = label.value.replace(/\s*\n\s*/g, " ");
      fitHeight(label);
      if (isPin) /** @type {Pin} */ (item).label = label.value;
      else /** @type {Step} */ (item).label = label.value.trim() ? label.value : null;
      this.#handlers.onEdit();
    });

    const note = el("input", { type: "text", className: "note", value: item.note, placeholder: "Notes" });
    note.addEventListener("input", () => {
      item.note = note.value;
      this.#handlers.onEdit();
    });

    const find = el("button", { className: "icon", title: "Show on the map", ariaLabel: "Show on the map" }, icon);
    find.addEventListener("click", () => this.#handlers.onFocus(at));

    const body = el("div", { className: "body" }, label, el("div", { className: "meta" }, meta), note);
    const row = el("div", { className: `row ${isPin ? "pin-row" : ""}` }, tick, find, body);
    row.dataset.id = item.id;
    if (isPin) {
      const remove = el("button", { className: "icon remove", title: "Delete pin", ariaLabel: "Delete pin" }, "×");
      remove.addEventListener("click", () => this.#handlers.onDeletePin(item.id));
      row.append(remove);
    }
    return row;
  }
}

/** @param {string} word @param {import("../Steps.js").Road} road @param {string} way */
function endRow(word, road, way) {
  return el("div", { className: "row end" }, el("span"), el("span", { className: "icon" }, "⚑"),
    el("div", { className: "body" }, el("div", { className: "end-text" }, `${word}: ${road.label ?? (road.osmName || `unnamed ${way}`)}`)));
}

/**
 * Grows a text area to its text. An unrenamed label shows the map's name as its placeholder, and
 * browsers don't count a placeholder in the height, so it is measured as if it were the text.
 * @param {HTMLTextAreaElement} area
 */
function fitHeight(area) {
  const { value } = area;
  if (!value) area.value = area.placeholder;
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
  if (!value) area.value = "";
}

/** @param {number} metres */
function formatDistance(metres) {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {Partial<HTMLElementTagNameMap[K]>} [props] @param {...(Node | string)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}
