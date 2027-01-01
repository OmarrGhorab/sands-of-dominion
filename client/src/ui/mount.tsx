import { effect } from "@preact/signals";
import { render, type ComponentChild } from "preact";
import { TooltipLayer } from "./components";
import { hideTooltip } from "./components/Tooltip";
import { layerHost } from "./components/overlay";
import { ServicesContext, type Services } from "./context";
import "./styles/index.css";

/**
 * Renders into `root` with the game's styles, language, direction and accessibility settings. `provide` wraps the view
 * and the tooltips alike, so that tooltips can use the same context. Returns the unmount function.
 */
export function mount(root: HTMLElement, services: Services, view: ComponentChild, provide: (children: ComponentChild) => ComponentChild = (children) => children): () => void {
  const { settings, localization, audio } = services;
  root.classList.add("sod-root");
  const layers = document.createElement("div");
  layers.className = "sod-layers";
  const body = document.createElement("div");
  body.className = "sod-body";
  root.replaceChildren(body, layers);
  layerHost.value = layers;
  const stop = effect(() => {
    const { palette, textScale, reducedMotion } = settings.signal.value;
    root.dataset.palette = palette;
    root.lang = document.documentElement.lang = localization.language.value;
    root.dir = localization.direction.value;
    document.documentElement.style.setProperty("--sod-text-scale", String(textScale));
    root.classList.toggle("is-still", reducedMotion);
    document.title = localization.t("title");
  });
  render(<ServicesContext.Provider value={{ settings, localization, audio }}>{provide(<>{view}<TooltipLayer /></>)}</ServicesContext.Provider>, body);
  return () => {
    stop();
    hideTooltip();
    render(null, body);
    root.replaceChildren();
    if (layerHost.peek() === layers) layerHost.value = undefined;
  };
}
