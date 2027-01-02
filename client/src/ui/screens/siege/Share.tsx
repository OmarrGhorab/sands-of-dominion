import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { linkTo, linkWith } from "../../../challenge/link";
import type { CastleShelf, OwnCastle } from "../../../challenge/shelf";
import type { OnlineApi } from "../../../network/contract";
import { Button, Dialog, Icon, TextField } from "../../components";
import { useServices, useText } from "../../context";
import { isName, NAME_LENGTH } from "../online/Account";
import { useAttempt } from "../online/errors";
import { Problem } from "../online/shared";

/** A link to read and to copy. Where the browser keeps its clipboard to itself, it can still be selected. */
export function LinkField({ label, link, fresh }: { label: string; link: string; fresh?: boolean }): JSX.Element {
  const text = useText();
  const { audio } = useServices();
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setCopied(false), [link]);
  // The button that made the link is gone, and the keyboard goes on here.
  useEffect(() => { if (fresh) box.current!.querySelector("button")!.focus(); }, []);
  const copy = (): void => void navigator.clipboard?.writeText(link).then(() => { setCopied(true); audio.play("complete"); }, () => audio.play("denied"));
  return <div ref={box} class="sod-save-new"><TextField label={label} latin value={link} onInput={() => undefined} /><Button icon={copied ? "check" : "copy"} onClick={copy}>{text.t(copied ? "siege.copied" : "siege.copy")}</Button></div>;
}

/** Two ways to hand a castle on: on the server, where attacks count, or inside the link. */
export function ShareDialog({ castle: own, shelf, online, onClose, onSignIn }: { castle: OwnCastle; shelf: CastleShelf; online: OnlineApi | undefined; onClose: () => void; onSignIn: () => void }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const [link, setLink] = useState("");
  const [guest, setGuest] = useState("");
  useEffect(() => { void linkWith(own.castle, own.name).then(setLink); }, [own]);
  const account = online?.account.value;
  const code = own.code;
  const [published] = useState(code);
  const publish = (): void => void attempt(async () => {
    if (!account) await online!.playAsGuest(guest.trim());
    shelf.publish(own.id, (await online!.publishCastle(own.name, own.castle)).castle.code);
  });
  return (
    <Dialog size="medium" icon="online" title={text.t("siege.share.title", { name: own.name })} onClose={onClose} footer={<Button onClick={onClose}>{text.t("close")}</Button>}>
      <div class="sod-share">
        <section>
          <h3><Icon name="trophy" />{text.t("siege.publish.title")}</h3>
          <p>{text.t("siege.publish.info")}</p>
          {code ? <LinkField label={text.t("siege.link")} link={linkTo(code)} fresh={!published} /> : (
            <>
              {online && !account && <div class="sod-save-new"><TextField label={text.t("siege.yourName")} value={guest} maxLength={NAME_LENGTH} onInput={setGuest} /><Button onClick={onSignIn}>{text.t("online.signIn")}</Button></div>}
              {online && (!account || account.guest) && <p class="sod-second">{text.t("siege.publish.guest")}</p>}
              <Problem problem={problem} />
              <Button variant="primary" icon="online" disabled={!online || busy || (!account && !isName(guest))} onClick={publish}>{text.t(busy ? "siege.publish.busy" : "siege.publish")}</Button>
              {busy && <p class="sod-second" role="status">{text.t("siege.publish.wait")}</p>}
            </>
          )}
        </section>
        <section>
          <h3><Icon name="friends" />{text.t("siege.link.title")}</h3>
          <p>{text.t("siege.link.info")}</p>
          <LinkField label={text.t("siege.link")} link={link} />
        </section>
      </div>
    </Dialog>
  );
}
