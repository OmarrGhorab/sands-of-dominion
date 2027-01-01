import { useState } from "preact/hooks";
import type { MessageKey } from "../../../localization";
import { OnlineError } from "../../../network/contract";

/** Runs server calls for a form: one at a time, with the last error as a message. */
export function useAttempt(): { busy: boolean; problem: MessageKey | undefined; attempt: (work: () => Promise<unknown>) => Promise<boolean> } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey>();
  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
      return true;
    } catch (error) {
      setProblem(`online.error.${error instanceof OnlineError ? error.code : "unknown"}`);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, attempt };
}
