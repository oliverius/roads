// @ts-check

/**
 * The bar between the map and the panel. Drag it, or focus it and use the arrow keys. On a wide
 * screen it sets the panel's width, which is kept; on a phone it shares the height between map
 * and list for the moment, and the next visit starts from the usual split again.
 * styles.css clamps both, so a width saved on a bigger window still fits a smaller one.
 */

/** @typedef {import("../Store.js").Settings} Settings */

const KEY_STEP_PX = 24;
const KEY_STEP_PERCENT = 5;

/**
 * @param {HTMLElement} divider @param {HTMLElement} app the grid holding map, divider and panel
 * @param {MediaQueryList} phone @param {Settings} settings
 */
export function makeDivider(divider, app, phone, settings) {
  const saved = Number(settings.get("panel"));
  if (saved > 0) app.style.setProperty("--panel-width", `${saved}px`);

  const orient = () => {
    divider.setAttribute("aria-orientation", phone.matches ? "horizontal" : "vertical");
    divider.title = phone.matches ? "Drag to share the screen between map and list" : "Drag to widen or narrow the panel";
  };
  orient();
  phone.addEventListener("change", orient);

  /** @param {number} px panel width */
  const setWidth = (px) => {
    const min = parseFloat(getComputedStyle(app).getPropertyValue("--panel-min")) || 0;
    const width = Math.round(Math.max(min, px));
    app.style.setProperty("--panel-width", `${width}px`);
    settings.set("panel", String(width));
  };
  /** @param {number} percent the map's share of the height */
  const setShare = (percent) => app.style.setProperty("--map-share", `${Math.min(100, Math.max(0, percent))}%`);

  divider.addEventListener("pointerdown", (event) => {
    divider.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  divider.addEventListener("pointermove", (event) => {
    if (!divider.hasPointerCapture(event.pointerId)) return;
    const box = app.getBoundingClientRect();
    if (phone.matches) setShare(((event.clientY - box.top) / box.height) * 100);
    else setWidth(box.right - event.clientX - divider.offsetWidth / 2);
  });

  divider.addEventListener("keydown", (event) => {
    const panel = /** @type {HTMLElement} */ (divider.nextElementSibling);
    const map = /** @type {HTMLElement} */ (divider.previousElementSibling);
    if (phone.matches) {
      const step = { ArrowUp: -KEY_STEP_PERCENT, ArrowDown: KEY_STEP_PERCENT }[event.key];
      if (!step) return;
      setShare((map.offsetHeight / app.offsetHeight) * 100 + step);
    } else {
      const step = { ArrowLeft: KEY_STEP_PX, ArrowRight: -KEY_STEP_PX }[event.key];
      if (!step) return;
      setWidth(panel.offsetWidth + step);
    }
    event.preventDefault();
  });
}
