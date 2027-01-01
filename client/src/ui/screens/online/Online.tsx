import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { PERSONALITIES } from "../../../generated/data";
import type { MessageKey } from "../../../localization";
import type { Recording } from "../../../simulation/protocol";
import type { Account, Friend, LeaderboardRow, MatchRow, OnlineApi, Room, RoomMode, RoomSettings, RoomSummary } from "../../../network/contract";
import { Button, Checkbox, Dialog, Emblem, Icon, IconButton, Portrait, ScrollArea, Segmented, Select, Tabs, TextField, Toggle, type Tab } from "../../components";
import { useText } from "../../context";
import { DIFFICULTY_KEYS, MAP_KEYS, SIZE_KEYS } from "../names";
import { RECKONING, roomFor, SIZES, START_GOODS } from "../skirmish";
import { MapPicker } from "../Skirmish";
import { useAttempt } from "./errors";

const SEATS = [3, 4, 6, 8, 10];
const MODES: readonly RoomMode[] = ["duel", "teams", "free_for_all", "cooperative"];
const Problem = ({ problem }: { problem: MessageKey | undefined }): JSX.Element | null => { const text = useText(); return problem ? <p class="sod-alert" role="alert"><Icon name="warning" />{text.t(problem)}</p> : null; };

/** Loads a list when the page opens and again on demand. */
function useLoaded<T>(load: () => Promise<T>): { value: T | undefined; problem: MessageKey | undefined; reload: () => void } {
  const [value, setValue] = useState<T>();
  const { problem, attempt } = useAttempt();
  const reload = (): void => void attempt(async () => setValue(await load()));
  useEffect(reload, []);
  return { value, problem, reload };
}

function SignIn({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const [mode, setMode] = useState<"signIn" | "register" | "guest">("signIn");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, problem, attempt } = useAttempt();
  const ready = name.trim().length >= 3 && (mode === "guest" || password.length >= 8);
  const submit = (): void => { if (ready) void attempt(() => (mode === "guest" ? online.playAsGuest(name.trim()) : mode === "register" ? online.register(name.trim(), password) : online.signIn(name.trim(), password))); };
  return (
    <div class="sod-sign-in">
      <Segmented label={text.t("online.account")} hideLabel value={mode} options={(["signIn", "register", "guest"] as const).map((value) => ({ value, label: text.t(`online.${value}`) }))} onChange={setMode} />
      <TextField label={text.t("online.name")} value={name} maxLength={20} autoComplete="username" autoFocus onInput={setName} onSubmit={submit} />
      {mode !== "guest" && <TextField label={text.t("online.password")} secret latin value={password} maxLength={72} autoComplete={mode === "register" ? "new-password" : "current-password"} onInput={setPassword} onSubmit={submit} />}
      <p class="sod-second">{text.t(mode === "guest" ? "online.guest.info" : mode === "register" ? "online.register.info" : "online.signIn.info")}</p>
      <Problem problem={problem} />
      <Button variant="primary" size="large" disabled={!ready || busy} onClick={submit}>{text.t(busy ? "online.wait" : `online.${mode}`)}</Button>
    </div>
  );
}

function CreateRoom({ online, onClose }: { online: OnlineApi; onClose: () => void }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const [room, setRoom] = useState<RoomSettings>({ name: text.t("room.defaultName", { name: online.account.peek()?.name ?? "" }), mode: "duel", map: 0, size: 128, seats: 2, isPrivate: false, startGoods: 100, reckoning: false, spectators: true });
  const change = (patch: Partial<RoomSettings>): void => setRoom((old) => ({ ...old, ...patch }));
  const create = (): void => void attempt(() => online.createRoom(room));
  return (
    <Dialog size="large" icon="plus" title={text.t("room.create")} onClose={onClose} footer={<><Problem problem={problem} /><Button onClick={onClose}>{text.t("cancel")}</Button><Button variant="primary" disabled={busy || !room.name.trim()} onClick={create}>{text.t("room.create")}</Button></>}>
      <div class="sod-setup">
        <section><h3>{text.t("skirmish.map")}</h3><MapPicker value={room.map} onChange={(map) => change({ map })} /></section>
        <section>
          <TextField label={text.t("room.name")} value={room.name} maxLength={32} autoFocus onInput={(name) => change({ name })} />
          <Segmented label={text.t("room.mode")} value={room.mode} options={MODES.map((mode) => ({ value: mode, label: text.t(`mode.${mode}`) }))} onChange={(mode) => change({ mode, seats: mode === "duel" ? 2 : Math.max(room.seats, 4), reckoning: mode === "free_for_all" })} />
          {room.mode !== "duel" && <Segmented label={text.t("room.seats")} value={room.seats} options={SEATS.filter((seats) => room.mode !== "teams" || seats % 2 === 0).map((seats) => ({ value: seats, label: text.number(seats) }))} onChange={(seats) => change({ seats, size: Math.max(room.size, roomFor(seats)) })} />}
          <Segmented label={text.t("skirmish.size")} value={room.size} options={SIZES.map((size) => ({ value: size as number, label: text.t(SIZE_KEYS[size]!) }))} onChange={(size) => change({ size })} />
          <Segmented label={text.t("skirmish.goods")} value={room.startGoods} options={START_GOODS.map((percent) => ({ value: percent as number, label: text.t(`goods.${percent}`) }))} onChange={(startGoods) => change({ startGoods })} />
          {room.mode !== "cooperative" && <Toggle label={text.t("reckoning.title")} info={text.t("reckoning.info", RECKONING)} checked={room.reckoning} onChange={(reckoning) => change({ reckoning })} />}
          <Checkbox label={text.t("room.private")} checked={room.isPrivate} onChange={(isPrivate) => change({ isPrivate })} />
          <Checkbox label={text.t("room.spectators")} checked={room.spectators} onChange={(spectators) => change({ spectators })} />
        </section>
      </div>
    </Dialog>
  );
}

function Lobby({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const { value: rooms, problem, reload } = useLoaded(() => online.rooms());
  const { busy, problem: joinProblem, attempt } = useAttempt();
  const [openOnly, setOpenOnly] = useState(true);
  const [code, setCode] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => { const timer = setInterval(reload, 5000); return () => clearInterval(timer); }, []);
  const shown = rooms?.filter((room) => !openOnly || (!room.started && room.players < room.seats));
  const searching = online.searching.value;
  const join = (room: RoomSummary): void => void attempt(() => (room.started ? online.spectate(room.id) : online.joinRoom(room.id)));
  return (
    <>
      <div class="sod-lobby-actions">
        <Button variant="primary" icon="plus" disabled={searching} onClick={() => setCreating(true)}>{text.t("room.create")}</Button>
        <Button icon={searching ? "hourglass" : "trophy"} disabled={busy} onClick={() => void attempt(() => (searching ? online.stopSearching() : online.findRanked()))}>{text.t(searching ? "online.stopSearch" : "online.ranked")}</Button>
        <div class="sod-join-code"><TextField label={text.t("room.code")} hideLabel latin placeholder={text.t("room.code")} value={code} maxLength={8} onInput={(next) => setCode(next.toUpperCase())} onSubmit={() => { if (code.trim()) void attempt(() => online.joinRoom(code.trim())); }} /><Button disabled={!code.trim() || busy} onClick={() => void attempt(() => online.joinRoom(code.trim()))}>{text.t("room.join")}</Button></div>
      </div>
      {searching && <p class="sod-searching" role="status"><Icon name="hourglass" />{text.t("online.searching")}</p>}
      <Problem problem={joinProblem ?? problem} />
      <div class="sod-lobby-filter"><Checkbox label={text.t("lobby.openOnly")} checked={openOnly} onChange={setOpenOnly} /></div>
      {!shown ? <p class="sod-empty" role="status">{text.t("loading")}</p> : shown.length === 0 ? <p class="sod-empty">{text.t("lobby.empty")}</p> : (
        <ul class="sod-rooms">
          {shown.map((room) => (
            <li key={room.id}>
              <div><strong><bdi>{room.name}</bdi></strong><small>{text.t("lobby.host")} <bdi>{room.host}</bdi></small></div>
              <span>{text.t(`mode.${room.mode}`)}</span><span>{text.t(MAP_KEYS[room.map] ?? "map.oasis")}</span><b class="sod-number">{text.t("resource.of", { have: room.players, limit: room.seats })}</b>
              <Button size="small" variant={room.started ? "secondary" : "primary"} disabled={busy || (room.started && !room.spectators)} icon={room.started ? "eye" : "next"} onClick={() => join(room)}>{text.t(room.started ? "room.watch" : "room.join")}</Button>
            </li>
          ))}
        </ul>
      )}
      {creating && <CreateRoom online={online} onClose={() => setCreating(false)} />}
    </>
  );
}

export function Chat({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLLIElement>(null);
  const messages = online.chat.value;
  const { attempt, problem } = useAttempt();
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages.length]);
  const send = (): void => { const words = draft.trim(); if (words) void attempt(async () => { await online.sendChat(words); setDraft(""); }); };
  return (
    <section class="sod-room-chat">
      <h3>{text.t("chat.title")}</h3>
      <ScrollArea label={text.t("chat.title")}><ul class="sod-chat-list" role="log">{messages.map((message) => <li key={message.id} class={message.system ? "is-system" : ""}>{!message.system && <strong><bdi>{message.from}</bdi></strong>} <bdi>{message.text}</bdi></li>)}<li ref={end} aria-hidden="true" /></ul></ScrollArea>
      <Problem problem={problem} />
      <div class="sod-chat-write"><TextField label={text.t("chat.write")} hideLabel placeholder={text.t("chat.write")} value={draft} maxLength={200} onInput={setDraft} onSubmit={send} /><IconButton icon="send" mirror label={text.t("chat.send")} onClick={send} /></div>
    </section>
  );
}

/** Friends who could take one of the open places. */
function InviteFriends({ online, room }: { online: OnlineApi; room: Room }): JSX.Element | null {
  const text = useText();
  const { value: friends } = useLoaded(() => online.friends());
  const { problem, attempt } = useAttempt();
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const here = new Set(room.seatList.map((seat) => seat.player?.id));
  const free = friends?.filter((friend) => friend.status === "online" && !friend.pending && !here.has(friend.id)) ?? [];
  if (!free.length || room.seatList.every((seat) => seat.player || seat.computer)) return null;
  const invite = (id: string): void => void attempt(async () => { await online.invite(id); setAsked(new Set([...asked, id])); });
  return <div class="sod-invite"><span class="sod-second">{text.t("room.invite")}</span>{free.map(({ id, name }) => <Button key={id} size="small" icon={asked.has(id) ? "check" : "plus"} disabled={asked.has(id)} onClick={() => invite(id)}><bdi>{name}</bdi></Button>)}<Problem problem={problem} /></div>;
}

function RoomView({ online, room, account }: { online: OnlineApi; room: Room; account: Account }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const host = room.hostId === account.id;
  const mine = room.seatList.find((seat) => seat.player?.id === account.id);
  const filled = room.seatList.filter((seat) => seat.player || seat.computer);
  const waiting = filled.filter((seat) => seat.player && seat.player.id !== room.hostId && !seat.ready).length;
  const canStart = filled.length >= 2 && waiting === 0;
  const teams = Array.from({ length: room.seats }, (_, team) => ({ value: team, label: text.number(team + 1) }));
  const lords = [{ value: -1, label: text.t("room.open") }, ...PERSONALITIES.map((_, id) => ({ value: id, label: text.lord(id) }))];
  return (
    <div class="sod-room">
      <section>
        <p class="sod-room-facts"><span>{text.t(`mode.${room.mode}`)}</span><span>{text.t(MAP_KEYS[room.map] ?? "map.oasis")}</span><span>{text.t(SIZE_KEYS[room.size] ?? "size.medium")}</span>{room.reckoning && <span>{text.t("reckoning.title")}</span>}<span>{text.t("room.code")}: <bdi class="sod-code">{room.code}</bdi></span></p>
        <ul class="sod-seats">
          {room.seatList.map((seat) => (
            <li key={seat.seat} class={seat.player || seat.computer ? "" : "is-open"}>
              <Emblem seat={seat.seat} personality={seat.computer?.personality} />
              <div class="sod-seat-name">
                {seat.player ? <><strong><bdi>{seat.player.name}</bdi>{seat.player.id === room.hostId && <Icon name="crown" />}</strong><small class="sod-number">{text.t("room.player", { rating: seat.player.rating, latency: seat.player.latency })}</small></>
                  : host ? <Select label={text.t("room.seat", { seat: seat.seat + 1 })} hideLabel value={seat.computer?.personality ?? -1} options={lords} onChange={(personality) => void attempt(() => online.setComputer(seat.seat, personality < 0 ? undefined : { personality, difficulty: seat.computer?.difficulty ?? 2 }))} />
                  : <strong>{seat.computer ? text.lord(seat.computer.personality) : text.t("room.open")}</strong>}
              </div>
              {seat.computer && host && <Select label={text.t("skirmish.difficulty")} hideLabel value={seat.computer.difficulty} options={DIFFICULTY_KEYS.map((key, id) => ({ value: id, label: text.t(key) }))} onChange={(difficulty) => void attempt(() => online.setComputer(seat.seat, { ...seat.computer!, difficulty }))} />}
              {(seat.player || seat.computer) && (host || seat === mine) ? <Select label={text.t("skirmish.team")} hideLabel value={seat.team} options={teams} onChange={(team) => void attempt(() => online.setTeam(seat.seat, team))} /> : (seat.player || seat.computer) && <span class="sod-second">{text.t("room.team", { team: seat.team + 1 })}</span>}
              {seat.player && <span class={seat.ready || seat.player.id === room.hostId ? "is-good" : "sod-second"}>{text.t(seat.player.id === room.hostId ? "lobby.host" : seat.ready ? "room.ready" : "room.notReady")}</span>}
              {host && seat.player && seat !== mine && <IconButton size="small" danger icon="cross" label={text.t("room.kick", { name: seat.player.name })} onClick={() => void attempt(() => online.kick(seat.seat))} />}
            </li>
          ))}
        </ul>
        <InviteFriends online={online} room={room} />
        <Problem problem={problem} />
        <div class="sod-room-actions">
          <Button icon="back" onClick={() => void attempt(() => online.leaveRoom())}>{text.t("room.leave")}</Button>
          {host ? <Button variant="primary" size="large" disabled={!canStart || busy} hint={canStart ? undefined : text.t(filled.length < 2 ? "room.needPlayers" : "room.needReady")} onClick={() => void attempt(() => online.startMatch())}>{text.t("room.start")}</Button>
            : mine && <Button variant={mine.ready ? "secondary" : "primary"} size="large" icon={mine.ready ? "check" : "army"} pressed={mine.ready} onClick={() => void attempt(() => online.setReady(!mine.ready))}>{text.t(mine.ready ? "room.ready" : "room.setReady")}</Button>}
        </div>
      </section>
      <Chat online={online} />
    </div>
  );
}

function Friends({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const { value: friends, problem, reload } = useLoaded(() => online.friends());
  const { problem: actProblem, attempt } = useAttempt();
  const [name, setName] = useState("");
  const act = (work: () => Promise<void>): void => void attempt(work).then(reload);
  const add = (): void => { if (name.trim()) act(async () => { await online.addFriend(name.trim()); setName(""); }); };
  const status = (friend: Friend): MessageKey => (friend.pending ? `friends.${friend.pending}` : `friends.${friend.status}`);
  return (
    <>
      <div class="sod-save-new"><TextField label={text.t("friends.name")} value={name} maxLength={20} onInput={setName} onSubmit={add} /><Button icon="plus" disabled={!name.trim()} onClick={add}>{text.t("friends.add")}</Button></div>
      <Problem problem={actProblem ?? problem} />
      {friends?.length === 0 && <p class="sod-empty">{text.t("friends.none")}</p>}
      <ul class="sod-rooms">
        {friends?.map((friend) => (
          <li key={friend.id}>
            <div><strong><bdi>{friend.name}</bdi></strong><small class={friend.status === "offline" || friend.pending ? "" : "is-good"}>{text.t(status(friend))}</small></div>
            {friend.pending === "incoming" && <><Button size="small" variant="primary" onClick={() => act(() => online.answerFriend(friend.id, true))}>{text.t("diplomacy.accept")}</Button><Button size="small" onClick={() => act(() => online.answerFriend(friend.id, false))}>{text.t("diplomacy.reject")}</Button></>}
            {friend.pending !== "incoming" && <IconButton size="small" danger icon="cross" label={text.t("friends.remove", { name: friend.name })} onClick={() => act(() => online.removeFriend(friend.id))} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function Table({ head, children }: { head: readonly MessageKey[]; children: ComponentChildren }): JSX.Element {
  const text = useText();
  return <div class="sod-scroll-table" tabIndex={0} role="group" aria-label={text.t("results.table")}><table class="sod-results"><thead><tr>{head.map((key) => <th key={key} scope="col">{text.t(key)}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function Leaderboard({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const { value: rows, problem } = useLoaded<readonly LeaderboardRow[]>(() => online.leaderboard());
  if (!rows) return problem ? <Problem problem={problem} /> : <p class="sod-empty" role="status">{text.t("loading")}</p>;
  if (!rows.length) return <p class="sod-empty">{text.t("board.empty")}</p>;
  return <Table head={["board.rank", "results.player", "board.rating", "board.wins", "board.losses"]}>{rows.map((row) => <tr key={row.id} class={row.id === account.id ? "is-me" : ""}><td>{text.number(row.rank)}</td><th scope="row"><bdi>{row.name}</bdi></th><td>{text.number(row.rating)}</td><td>{text.number(row.wins)}</td><td>{text.number(row.losses)}</td></tr>)}</Table>;
}
type OnReplay = ((recording: Recording) => void) | undefined;
function History({ online, onReplay }: { online: OnlineApi; onReplay: OnReplay }): JSX.Element {
  const text = useText();
  const { busy, problem: replayProblem, attempt } = useAttempt();
  const { value: rows, problem } = useLoaded<readonly MatchRow[]>(() => online.history());
  if (!rows) return problem ? <Problem problem={problem} /> : <p class="sod-empty" role="status">{text.t("loading")}</p>;
  if (!rows.length) return <p class="sod-empty">{text.t("history.empty")}</p>;
  const watch = (id: string): void => void attempt(async () => onReplay!(await online.replay(id)));
  return <><Problem problem={replayProblem} /><Table head={["history.when", "history.result", "skirmish.map", "history.against", "history.length", "board.rating", "replay.title"]}>{rows.map((row) => <tr key={row.id}><td>{text.date(row.playedAt)}</td><td class={row.won ? "is-good" : "is-bad"}>{text.t(row.won ? "history.won" : "history.lost")}</td><td>{text.t(MAP_KEYS[row.map] ?? "map.oasis")}</td><th scope="row"><bdi>{row.opponents.join(", ")}</bdi></th><td>{text.duration(row.seconds)}</td><td>{text.signed(row.ratingChange)}</td><td>{row.hasReplay && onReplay && <IconButton size="small" icon="command.play" disabled={busy} label={text.t("replay.watch")} onClick={() => watch(row.id)} />}</td></tr>)}</Table></>;
}

type Page = "lobby" | "friends" | "board" | "history";

export function OnlineScreen({ online, onBack, onReplay }: { online: OnlineApi; onBack: () => void; onReplay: OnReplay }): JSX.Element {
  const text = useText();
  const [page, setPage] = useState<Page>("lobby");
  const account = online.account.value;
  const room = online.room.value;
  const tabs: readonly Tab<Page>[] = [{ id: "lobby", label: text.t("lobby.title"), icon: "online" }, { id: "friends", label: text.t("friends.title"), icon: "friends" }, { id: "board", label: text.t("board.title"), icon: "trophy" }, { id: "history", label: text.t("history.title"), icon: "history" }];
  return (
    <Dialog size={account ? "large" : "small"} icon="online" title={room ? room.name : text.t("main.online")} onClose={onBack}>
        {!account ? <SignIn online={online} /> : room ? <RoomView online={online} room={room} account={account} /> : (
          <>
            <div class="sod-account"><div class="sod-account-portrait"><Portrait ruler="player" /></div><strong><bdi>{account.name}</bdi></strong><span class="sod-second">{account.guest ? text.t("online.guestAccount") : text.t("online.rating", { rating: account.rating })}</span><Button size="small" variant="quiet" onClick={() => void online.signOut()}>{text.t("online.signOut")}</Button></div>
            <Tabs label={text.t("main.online")} tabs={tabs} value={page} onChange={setPage}>{page === "lobby" ? <Lobby online={online} /> : page === "friends" ? <Friends online={online} /> : page === "board" ? <Leaderboard online={online} account={account} /> : <History online={online} onReplay={onReplay} />}</Tabs>
          </>
        )}
    </Dialog>
  );
}
