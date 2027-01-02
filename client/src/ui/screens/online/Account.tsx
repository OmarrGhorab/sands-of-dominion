import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Account, OnlineApi } from "../../../network/contract";
import { Button, Dialog, TextField } from "../../components";
import { useText } from "../../context";
import { useAttempt } from "./errors";
import { Pending, Problem, useLoaded } from "./shared";

/** What the server asks of every name and password. */
export const isName = (name: string): boolean => name.trim().length >= 3;
export const isPassword = (password: string): boolean => password.length >= 8;
export const NAME_LENGTH = 20;
export const PASSWORD_LENGTH = 72;

/** A guest becomes a player with a password. Friends, matches and maps stay. */
function Keep({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const [name, setName] = useState(account.name);
  const [password, setPassword] = useState("");
  const { busy, problem, attempt } = useAttempt();
  const ready = isName(name) && isPassword(password);
  const keep = (): void => { if (ready) void attempt(() => online.register(name.trim(), password)); };
  return (
    <section>
      <h3>{text.t("account.keep")}</h3>
      <p class="sod-second">{text.t("account.keep.info")}</p>
      <TextField label={text.t("online.name")} value={name} maxLength={NAME_LENGTH} autoComplete="username" autoFocus onInput={setName} onSubmit={keep} />
      <TextField label={text.t("online.password")} secret latin value={password} maxLength={PASSWORD_LENGTH} autoComplete="new-password" onInput={setPassword} onSubmit={keep} />
      <Problem problem={problem} />
      <Button variant="primary" disabled={!ready || busy} onClick={keep}>{text.t("online.register")}</Button>
    </section>
  );
}

function Rename({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const [name, setName] = useState(account.name);
  const { busy, problem, attempt } = useAttempt();
  const ready = isName(name) && name.trim() !== account.name;
  const rename = (): void => { if (ready) void attempt(() => online.rename(name.trim())); };
  return (
    <section>
      <div class="sod-save-new"><TextField label={text.t("online.name")} value={name} maxLength={NAME_LENGTH} autoComplete="username" autoFocus onInput={setName} onSubmit={rename} /><Button disabled={!ready || busy} onClick={rename}>{text.t("account.rename")}</Button></div>
      <Problem problem={problem} />
    </section>
  );
}

function Password({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [changed, setChanged] = useState(false);
  const { busy, problem, attempt } = useAttempt();
  const ready = !!current && isPassword(next);
  const change = (): void => {
    if (!ready) return;
    setChanged(false);
    void attempt(() => online.changePassword(current, next)).then((done) => { if (done) { setCurrent(""); setNext(""); setChanged(true); } });
  };
  return (
    <section>
      <h3>{text.t("account.password")}</h3>
      <p class="sod-second">{text.t("account.password.info")}</p>
      <TextField label={text.t("account.password.current")} secret latin value={current} maxLength={PASSWORD_LENGTH} autoComplete="current-password" onInput={setCurrent} onSubmit={change} />
      <TextField label={text.t("account.password.next")} secret latin value={next} maxLength={PASSWORD_LENGTH} autoComplete="new-password" onInput={setNext} onSubmit={change} />
      <Problem problem={problem} />
      {changed && <p class="is-good" role="status">{text.t("account.password.changed")}</p>}
      <Button disabled={!ready || busy} onClick={change}>{text.t("account.password.change")}</Button>
    </section>
  );
}

function Devices({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const { value: devices, problem, reload } = useLoaded(() => online.devices());
  const { busy, problem: endProblem, attempt } = useAttempt();
  const end = (id: string): void => void attempt(() => online.signOutDevice(id)).then(reload);
  return (
    <section>
      <h3>{text.t("account.devices")}</h3>
      <Problem problem={endProblem} />
      {!devices ? <Pending problem={problem} /> : (
        <ul class="sod-rooms">
          {devices.map(({ id, created, last_used, current }) => (
            <li key={id}>
              <div><strong>{current ? text.t("account.devices.this") : text.t("account.devices.used", { time: text.date(last_used) })}</strong><small>{text.t("account.devices.since", { date: text.day(created) })}</small></div>
              {!current && <Button size="small" disabled={busy} onClick={() => end(id)}>{text.t("online.signOut")}</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Delete({ online, account, onClose }: { online: OnlineApi; account: Account; onClose: () => void }): JSX.Element {
  const text = useText();
  const [confirm, setConfirm] = useState("");
  const { busy, problem, attempt } = useAttempt();
  const ready = account.password ? !!confirm : confirm.trim() === account.name;
  const remove = (): void => { if (ready) void attempt(() => online.deleteAccount(account.password ? confirm : confirm.trim())); };
  return (
    <Dialog size="small" icon="warning" title={text.t("account.delete")} onClose={onClose} footer={<><Button onClick={onClose}>{text.t("cancel")}</Button><Button variant="danger" disabled={!ready || busy} onClick={remove}>{text.t("account.delete.confirm")}</Button></>}>
      <div class="sod-sign-in">
        <p>{text.t("account.delete.info")}</p>
        {account.password
          ? <TextField label={text.t("online.password")} secret latin value={confirm} maxLength={PASSWORD_LENGTH} autoComplete="current-password" autoFocus onInput={setConfirm} onSubmit={remove} />
          : <TextField label={text.t("account.delete.name", { name: account.name })} value={confirm} maxLength={NAME_LENGTH} autoFocus onInput={setConfirm} onSubmit={remove} />}
        <Problem problem={problem} />
      </div>
    </Dialog>
  );
}

/** Everything that is about the account itself and not about playing. */
export function AccountDialog({ online, account, onClose }: { online: OnlineApi; account: Account; onClose: () => void }): JSX.Element {
  const text = useText();
  const [deleting, setDeleting] = useState(false);
  return (
    <Dialog size="medium" icon="settings" title={text.t("online.account")} onClose={onClose}>
      {/* A new name or the end of being a guest starts the page afresh. */}
      <div class="sod-account-page" key={`${account.name} ${account.guest}`}>
        {account.guest ? <Keep online={online} account={account} /> : <Rename online={online} account={account} />}
        {account.password && <Password online={online} />}
        <Devices online={online} />
        <section>
          <h3>{text.t("account.delete")}</h3>
          <p class="sod-second">{text.t("account.delete.info")}</p>
          <Button variant="danger" onClick={() => setDeleting(true)}>{text.t("account.delete")}</Button>
        </section>
      </div>
      {deleting && <Delete online={online} account={account} onClose={() => setDeleting(false)} />}
    </Dialog>
  );
}
