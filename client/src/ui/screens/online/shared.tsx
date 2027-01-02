import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { MessageKey } from "../../../localization";
import { Icon } from "../../components";
import type { Recording } from "../../../simulation/protocol";
import { useText } from "../../context";
import { useAttempt } from "./errors";

export const Problem = ({ problem }: { problem: MessageKey | undefined }): JSX.Element | null => { const text = useText(); return problem ? <p class="sod-alert" role="alert"><Icon name="warning" />{text.t(problem)}</p> : null; };

/** Shows a recorded match. For an attack on a castle comes the name of the castle. */
export type ShowReplay = (recording: Recording, siege?: string) => void;

/** Loads something when the page opens, when `key` changes, and on demand. */
export function useLoaded<T>(load: () => Promise<T>, key?: unknown): { value: T | undefined; problem: MessageKey | undefined; reload: () => void } {
  const [loaded, setLoaded] = useState<{ key: unknown; value: T }>();
  const { problem, attempt } = useAttempt();
  // A slow answer to an old question must not take the place of the new one.
  const wanted = useRef(key);
  wanted.current = key;
  const reload = (): void => void attempt(async () => { const value = await load(); if (wanted.current === key) setLoaded({ key, value }); });
  useEffect(reload, [key]);
  return { value: loaded?.key === key ? loaded?.value : undefined, problem, reload };
}

/** What stands in for a page until it is loaded, or says why it can't be. */
export function Pending({ problem }: { problem: MessageKey | undefined }): JSX.Element {
  const text = useText();
  return problem ? <Problem problem={problem} /> : <p class="sod-empty" role="status">{text.t("loading")}</p>;
}

/** `name` is the column that heads the rows. */
export function Table({ label, head, name, children }: { label: string; head: readonly MessageKey[]; name: MessageKey; children: ComponentChildren }): JSX.Element {
  const text = useText();
  return <div class="sod-scroll-table" tabIndex={0} role="group" aria-label={label}><table class="sod-results"><thead><tr>{head.map((key) => <th key={key} scope="col" class={key === name ? "is-name" : ""}>{text.t(key)}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
