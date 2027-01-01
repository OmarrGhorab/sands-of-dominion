import { Button, Dialog } from "../components";
import type { Services } from "../context";
import { mount } from "../mount";
import { Backdrop } from "./index";

export interface FailureOptions extends Services {
  what: "match" | "renderer";
  /** Technical detail, shown small for bug reports. */
  message: string;
  onMenu: () => void;
  /** Leave out when there is no save. */
  onLoad?: () => void;
}

/** Tells the player that the match can't go on and what to do next. */
export function createFailure(root: HTMLElement, options: FailureOptions): () => void {
  const { localization: text, what, message, onMenu, onLoad } = options;
  const Failure = () => (
    <div class="sod-menu-screen">
      <Backdrop />
      <Dialog icon="warning" title={text.t(`failure.${what}`)} footer={<><Button onClick={onMenu}>{text.t("failure.menu")}</Button>{onLoad && <Button variant="primary" icon="load" onClick={onLoad}>{text.t("failure.load")}</Button>}</>}>
        <p>{text.t(`failure.${what}.info`)}</p>
        <p class="sod-second" dir="ltr">{message}</p>
      </Dialog>
    </div>
  );
  return mount(root, options, <Failure />);
}
