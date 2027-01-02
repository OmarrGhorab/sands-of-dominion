import { Fragment, type JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { BY_FORCE, ENDS } from "../../../game/ends";
import { ALL_MECHANICS, hasMechanic, MECHANICS } from "../../../game/mechanics";
import { OFFICES, otherOffice, type OfficeName } from "../../../game/offices";
import { PERSONALITIES } from "../../../generated/data";
import type { MessageKey } from "../../../localization";
import type { Recording } from "../../../simulation/protocol";
import { levelOf } from "../../../network/progress";
import { rulersOf, waitsFor } from "../../../network/rooms";
import type { Account, Friend, OnlineApi, Room, RoomMode, RoomPlayer, RoomSettings, RoomSummary } from "../../../network/contract";
import { Button, Checkbox, Cloth, Dialog, Emblem, Icon, IconButton, Portrait, ScrollArea, Segmented, Select, Tabs, TextField, type Tab } from "../../components";
import { useText } from "../../context";
import { DIFFICULTY_KEYS, MAP_KEYS, OFFICE_ICONS, SIZE_KEYS } from "../names";
import { roomFor, SIZES, START_GOODS } from "../skirmish";
import { EndPicker, MapPicker, MechanicPicker } from "../Skirmish";
import { AccountDialog, isName, isPassword, NAME_LENGTH, PASSWORD_LENGTH } from "./Account";
import { History, Leaderboard } from "./Board";
import { useAttempt } from "./errors";
import { titleName } from "./Honours";
import { Moderation } from "./Moderation";
import { Play } from "./Play";
import { OwnProfile, PersonButton, rulerOf } from "./Profile";
import { Pending, Problem, useLoaded } from "./shared";

const SEATS = [3, 4, 6, 8, 10];
const MODES: readonly RoomMode[] = ["duel", "teams", "free_for_all", "cooperative"];

function SignIn({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const [mode, setMode] = useState<"signIn" | "register" | "guest">("signIn");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, problem, attempt } = useAttempt();
  // A server that can't be asked shows its problem when the player signs in.
  const { value: google } = useLoaded(() => online.google());
  const ready = isName(name) && (mode === "guest" || isPassword(password));
  const submit = (): void => { if (ready) void attempt(() => (mode === "guest" ? online.playAsGuest(name.trim()) : mode === "register" ? online.register(name.trim(), password) : online.signIn(name.trim(), password))); };
  return (
    <div class="sod-sign-in">
      <Segmented label={text.t("online.account")} hideLabel value={mode} options={(["signIn", "register", "guest"] as const).map((value) => ({ value, label: text.t(`online.${value}`) }))} onChange={setMode} />
      <TextField label={text.t("online.name")} value={name} maxLength={NAME_LENGTH} autoComplete="username" autoFocus onInput={setName} onSubmit={submit} />
      {mode !== "guest" && <TextField label={text.t("online.password")} secret latin value={password} maxLength={PASSWORD_LENGTH} autoComplete={mode === "register" ? "new-password" : "current-password"} onInput={setPassword} onSubmit={submit} />}
      <p class="sod-second">{text.t(mode === "guest" ? "online.guest.info" : mode === "register" ? "online.register.info" : "online.signIn.info")}</p>
      <Problem problem={problem} />
      <Button variant="primary" size="large" disabled={!ready || busy} onClick={submit}>{text.t(busy ? "online.wait" : `online.${mode}`)}</Button>
      {google && mode !== "guest" && <Button onClick={() => location.assign(google)}>{text.t("online.google")}</Button>}
    </div>
  );
}

function CreateRoom({ online, onClose }: { online: OnlineApi; onClose: () => void }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const [room, setRoom] = useState<RoomSettings>({ name: text.t("room.defaultName", { name: online.account.peek()?.name ?? "" }), mode: "duel", map: 0, size: 128, seats: 2, isPrivate: false, startGoods: 100, mechanics: ALL_MECHANICS, ...BY_FORCE, spectators: true });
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
          <MechanicPicker value={room.mechanics} onChange={(mechanics) => change({ mechanics })} />
          <EndPicker value={room} without={room.mode === "cooperative" ? "reckoning" : undefined} onChange={change} />
          <Checkbox label={text.t("room.private")} checked={room.isPrivate} onChange={(isPrivate) => change({ isPrivate })} />
          <Checkbox label={text.t("room.spectators")} checked={room.spectators} onChange={(spectators) => change({ spectators })} />
        </section>
      </div>
    </Dialog>
  );
}

function Lobby({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const { value: rooms, problem, reload } = useLoaded(() => online.rooms());
  const { busy, problem: joinProblem, attempt } = useAttempt();
  const [openOnly, setOpenOnly] = useState(true);
  const [code, setCode] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => { const timer = setInterval(reload, 5000); return () => clearInterval(timer); }, []);
  const shown = rooms?.filter((room) => !openOnly || (!room.started && room.players < room.seats));
  const join = (room: RoomSummary): void => void attempt(() => (room.started ? online.spectate(room.id) : online.joinRoom(room.id)));
  return (
    <>
      <Play online={online} account={account} />
      <div class="sod-lobby-actions">
        <h3>{text.t("lobby.title")}</h3>
        <Button icon="plus" disabled={!!online.queue.value} onClick={() => setCreating(true)}>{text.t("room.create")}</Button>
        <div class="sod-join-code"><TextField label={text.t("room.code")} hideLabel latin placeholder={text.t("room.code")} value={code} maxLength={8} onInput={(next) => setCode(next.toUpperCase())} onSubmit={() => { if (code.trim()) void attempt(() => online.joinRoom(code.trim())); }} /><Button disabled={!code.trim() || busy} onClick={() => void attempt(() => online.joinRoom(code.trim()))}>{text.t("room.join")}</Button></div>
      </div>
      <Problem problem={joinProblem ?? problem} />
      <div class="sod-lobby-filter"><Checkbox label={text.t("lobby.openOnly")} checked={openOnly} onChange={setOpenOnly} /></div>
      {!shown ? <Pending problem={undefined} /> : shown.length === 0 ? <p class="sod-empty">{text.t("lobby.empty")}</p> : (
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
      <ScrollArea label={text.t("chat.title")}><div role="log"><ul class="sod-chat-list">{messages.map((message) => <li key={message.id} class={message.system ? "is-system" : ""}>{!message.system && (message.author ? <PersonButton online={online} person={{ id: message.author, name: message.from }} /> : <strong><bdi>{message.from}</bdi></strong>)} <bdi>{message.text}</bdi></li>)}<li ref={end} aria-hidden="true" /></ul></div></ScrollArea>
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
  const here = new Set(room.seatList.flatMap(rulersOf).map(({ id }) => id));
  const free = friends?.filter((friend) => friend.status === "online" && !friend.pending && !friend.blocked && !here.has(friend.id)) ?? [];
  const full = room.seatList.every(({ player, computer, shared }) => computer || (player && (!shared || shared.partner)));
  if (!free.length || full) return null;
  const invite = (id: string): void => void attempt(async () => { await online.invite(id); setAsked(new Set([...asked, id])); });
  return <div class="sod-invite"><span class="sod-second">{text.t("room.invite")}</span>{free.map(({ id, name }) => <Button key={id} size="small" icon={asked.has(id) ? "check" : "plus"} disabled={asked.has(id)} onClick={() => invite(id)}><bdi>{name}</bdi></Button>)}<Problem problem={problem} /></div>;
}

const WAITS = { players: "room.needPlayers", partner: "room.needPartner", ready: "room.needReady" } as const;

function RoomView({ online, room, account }: { online: OnlineApi; room: Room; account: Account }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const host = room.hostId === account.id;
  const mine = room.seatList.find((seat) => rulersOf(seat).some(({ id }) => id === account.id));
  const me = mine && rulersOf(mine).find(({ id }) => id === account.id);
  const owner = mine?.player === me;
  const waits = waitsFor(room);
  const teams = Array.from({ length: room.seats }, (_, team) => ({ value: team, label: text.number(team + 1) }));
  const lords = [{ value: -1, label: text.t("room.open") }, ...PERSONALITIES.map((_, id) => ({ value: id, label: text.lord(id) }))];

  const nameOf = (person: RoomPlayer): JSX.Element => <><strong><PersonButton online={online} person={person} />{person.id === room.hostId && <Icon name="crown" />}</strong>{titleName(text, person.look.title) && <small class="sod-bearing">{titleName(text, person.look.title)}</small>}<small class="sod-number">{text.t("room.player", { rating: person.rating, latency: person.latency })}</small></>;
  const stateOf = (person: RoomPlayer): JSX.Element => (
    <>
      <span class={person.ready ? "is-good" : "sod-second"}>{text.t(person.id === room.hostId ? "lobby.host" : person.ready ? "room.ready" : "room.notReady")}</span>
      {host && person !== me && <IconButton size="small" danger icon="cross" label={text.t("room.kick", { name: person.name })} onClick={() => void attempt(() => online.kick(person.id))} />}
    </>
  );
  const officeTag = (office: OfficeName): JSX.Element => <span class="sod-office"><Icon name={OFFICE_ICONS[office]} />{text.t(`office.${office}`)}</span>;
  // Whoever sits in somebody else's castle can still move to one of their own.
  const sit = (seat: number): JSX.Element => <Button size="small" disabled={busy} onClick={() => void attempt(() => online.takeSeat(seat))}>{text.t("room.sit")}</Button>;
  return (
    <div class="sod-room">
      <section>
        <p class="sod-room-facts"><span>{text.t(`mode.${room.mode}`)}</span><span>{text.t(MAP_KEYS[room.map] ?? "map.oasis")}</span><span>{text.t(SIZE_KEYS[room.size] ?? "size.medium")}</span>{ENDS.filter((end) => room[end]).map((end) => <span key={end}>{text.t(`${end}.title`)}</span>)}{MECHANICS.filter((key) => hasMechanic(room.mechanics, key)).map((key) => <span key={key}>{text.t(`mechanic.${key}.title`)}</span>)}<span>{text.t("room.code")}: <bdi class="sod-code">{room.code}</bdi></span></p>
        <ul class="sod-seats">
          {room.seatList.map((seat) => (
            <Fragment key={seat.seat}>
              <li class={seat.player || seat.computer ? "" : "is-open"}>
                <Emblem seat={seat.seat} personality={seat.computer?.personality} />
                {seat.player && <Cloth banner={seat.player.look.banner} />}
                <div class="sod-seat-name">
                  {seat.player ? nameOf(seat.player)
                    : host ? <Select label={text.t("room.seat", { seat: seat.seat + 1 })} hideLabel value={seat.computer?.personality ?? -1} options={lords} onChange={(personality) => void attempt(() => online.setComputer(seat.seat, personality < 0 ? undefined : { personality, difficulty: seat.computer?.difficulty ?? 2 }))} />
                    : <strong>{seat.computer ? text.lord(seat.computer.personality) : text.t("room.open")}</strong>}
                </div>
                {seat.shared && officeTag(seat.shared.office)}
                {seat.computer && host && <Select label={text.t("skirmish.difficulty")} hideLabel value={seat.computer.difficulty} options={DIFFICULTY_KEYS.map((key, id) => ({ value: id, label: text.t(key) }))} onChange={(difficulty) => void attempt(() => online.setComputer(seat.seat, { ...seat.computer!, difficulty }))} />}
                {(seat.player || seat.computer) && (host || seat === mine) ? <Select label={text.t("skirmish.team")} hideLabel value={seat.team} options={teams} onChange={(team) => void attempt(() => online.setTeam(seat.seat, team))} /> : (seat.player || seat.computer) && <span class="sod-second">{text.t("room.team", { team: seat.team + 1 })}</span>}
                {seat.player ? stateOf(seat.player) : !seat.computer && me && !owner && sit(seat.seat)}
              </li>
              {seat.shared && (
                <li class={`is-second${seat.shared.partner ? "" : " is-open"}`}>
                  {seat.shared.partner && <Cloth banner={seat.shared.partner.look.banner} />}
                  <div class="sod-seat-name">{seat.shared.partner ? nameOf(seat.shared.partner) : <strong>{text.t(seat === mine ? "castle.waiting" : "castle.open")}</strong>}</div>
                  {officeTag(otherOffice(seat.shared.office))}
                  {seat.shared.partner ? stateOf(seat.shared.partner) : seat !== mine && sit(seat.seat)}
                </li>
              )}
            </Fragment>
          ))}
        </ul>
        {mine && (
          <div class="sod-castle">
            {mine.shared ? <Segmented label={text.t("office.choose")} value={owner ? mine.shared.office : otherOffice(mine.shared.office)} options={OFFICES.map((office) => ({ value: office, label: text.t(`office.${office}`), art: <Icon name={OFFICE_ICONS[office]} /> }))} onChange={(office) => void attempt(() => online.setOffice(office))} /> : <Icon name="friends" />}
            <p class="sod-second">{text.t(mine.shared ? `office.${owner ? mine.shared.office : otherOffice(mine.shared.office)}.info` : "castle.info")}</p>
            {owner && !mine.shared?.partner && <Button size="small" onClick={() => void attempt(() => online.shareCastle(!mine.shared))}>{text.t(mine.shared ? "castle.alone" : "castle.share")}</Button>}
          </div>
        )}
        <InviteFriends online={online} room={room} />
        <Problem problem={problem} />
        <div class="sod-room-actions">
          <Button icon="back" onClick={() => void attempt(() => online.leaveRoom())}>{text.t("room.leave")}</Button>
          {host ? <Button variant="primary" size="large" disabled={!!waits || busy} hint={waits && text.t(WAITS[waits])} onClick={() => void attempt(() => online.startMatch())}>{text.t("room.start")}</Button>
            : me && <Button variant={me.ready ? "secondary" : "primary"} size="large" icon={me.ready ? "check" : "army"} pressed={me.ready} onClick={() => void attempt(() => online.setReady(!me.ready))}>{text.t(me.ready ? "room.ready" : "room.setReady")}</Button>}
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
  // Somebody asked, answered or came online.
  const changes = online.friendsChanged.value;
  useEffect(() => { if (changes) reload(); }, [changes]);
  const act = (work: () => Promise<void>): void => void attempt(work).then(reload);
  const add = (): void => { if (name.trim()) act(async () => { await online.addFriend(name.trim()); setName(""); }); };
  const status = (friend: Friend): MessageKey => (friend.blocked ? "friends.blocked" : friend.pending ? `friends.${friend.pending}` : `friends.${friend.status}`);
  return (
    <>
      <div class="sod-save-new"><TextField label={text.t("friends.name")} value={name} maxLength={NAME_LENGTH} onInput={setName} onSubmit={add} /><Button icon="plus" disabled={!name.trim()} onClick={add}>{text.t("friends.add")}</Button></div>
      <Problem problem={actProblem ?? problem} />
      {friends?.length === 0 && <p class="sod-empty">{text.t("friends.none")}</p>}
      <ul class="sod-rooms">
        {friends?.map((friend) => (
          <li key={friend.id}>
            <div><PersonButton online={online} person={friend} /><small class={friend.status === "offline" || friend.pending || friend.blocked ? "" : "is-good"}>{text.t(status(friend))}</small></div>
            {friend.pending === "incoming" && <><Button size="small" variant="primary" onClick={() => act(() => online.answerFriend(friend.id, true))}>{text.t("diplomacy.accept")}</Button><Button size="small" onClick={() => act(() => online.answerFriend(friend.id, false))}>{text.t("diplomacy.reject")}</Button></>}
            {friend.blocked && <Button size="small" onClick={() => act(() => online.block(friend.id, false))}>{text.t("friends.unblock")}</Button>}
            {!friend.blocked && friend.pending !== "incoming" && <IconButton size="small" danger icon="cross" label={text.t("friends.remove", { name: friend.name })} onClick={() => act(() => online.removeFriend(friend.id))} />}
          </li>
        ))}
      </ul>
    </>
  );
}

type Page = "play" | "profile" | "friends" | "board" | "history" | "moderation";

export function OnlineScreen({ online, onBack, onReplay }: { online: OnlineApi; onBack: () => void; onReplay: ((recording: Recording) => void) | undefined }): JSX.Element {
  const text = useText();
  const [page, setPage] = useState<Page>("play");
  const [managing, setManaging] = useState(false);
  const account = online.account.value;
  const room = online.room.value;
  const tabs: readonly Tab<Page>[] = [{ id: "play", label: text.t("play.title"), icon: "online" }, { id: "profile", label: text.t("profile.title"), icon: "crown" }, { id: "friends", label: text.t("friends.title"), icon: "friends" }, { id: "board", label: text.t("board.title"), icon: "trophy" }, { id: "history", label: text.t("history.title"), icon: "history" }, ...(account?.moderator ? [{ id: "moderation" as const, label: text.t("moderation.title"), icon: "guard" as const }] : [])];
  return (
    <Dialog size={account ? "large" : "small"} icon="online" title={room ? room.name : text.t("main.online")} onClose={onBack}>
        {!account ? <SignIn online={online} /> : room ? <RoomView online={online} room={room} account={account} /> : (
          <>
            <div class="sod-account"><div class="sod-account-portrait"><Portrait ruler={rulerOf(account.portrait)} /></div><strong><bdi>{account.name}</bdi></strong><span class="sod-second">{account.guest ? text.t("online.guestAccount") : titleName(text, account.look.title)}</span><span class="sod-second">{text.t("level", { level: levelOf(account.experience).level })}</span><Button size="small" variant="quiet" icon="settings" onClick={() => setManaging(true)}>{text.t("online.account")}</Button><Button size="small" variant="quiet" onClick={() => void online.signOut()}>{text.t("online.signOut")}</Button></div>
            <Tabs label={text.t("main.online")} tabs={tabs} value={page} onChange={setPage}>{page === "play" ? <Lobby online={online} account={account} /> : page === "profile" ? <OwnProfile online={online} account={account} /> : page === "friends" ? <Friends online={online} /> : page === "board" ? <Leaderboard online={online} account={account} /> : page === "moderation" ? <Moderation online={online} /> : <History online={online} onReplay={onReplay} />}</Tabs>
            {managing && <AccountDialog online={online} account={account} onClose={() => setManaging(false)} />}
          </>
        )}
    </Dialog>
  );
}
