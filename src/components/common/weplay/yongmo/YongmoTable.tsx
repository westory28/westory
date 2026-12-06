import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import "@fontsource/noto-serif-kr/400.css";
import "@fontsource/noto-serif-kr/700.css";
import type {
  YongmoFact,
  YongmoRole,
  YongmoSpeechInput,
} from "../../../../../functions/yongmoCore.mjs";
import {
  YONGMO_ACTION_TEXT,
  YONGMO_ROLE_TEXT,
  YONGMO_RULE_TEXT,
  josa,
  yongmoDayName,
  yongmoSpeechText,
} from "../../../../lib/yongmoText";
import InfoHelp from "../../InfoHelp";
import {
  YongmoEmblem,
  YongmoFace,
  YongmoRoleArt,
  YongmoScene,
  YongmoTitle,
  yongmoFaces,
} from "./YongmoArt";
import {
  YongmoFullscreenButton,
  YongmoSoundButton,
  yongmoMenuIcon,
} from "./YongmoShell";
import type { YongmoSession } from "./yongmoSession";
import type { YongmoCue } from "./useYongmoMusic";
import "./yongmo.css";

const ROLE_ORDER: YongmoRole[] = [
  "bandit",
  "mole",
  "constable",
  "physician",
  "shaman",
  "commoner",
];
const CLAIMABLE: YongmoRole[] = [
  "constable",
  "physician",
  "shaman",
  "commoner",
];
type Compose = "" | "suspect" | "trust" | "claim";
// How long a notice stays up in a timed room before the table shows again.
const NOTICE_MS = { role: 9000, dawn: 7000, tally: 4500, verdict: 6500 };

/** Seconds left until a server deadline, ticking only while one is set. */
function useCountdown(deadlineMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadlineMs) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [deadlineMs]);
  return deadlineMs ? Math.max(0, Math.ceil((deadlineMs - now) / 1000)) : -1;
}

export default function YongmoTable({
  session,
  solo,
  onCue,
}: {
  session: YongmoSession;
  solo: boolean;
  /** Told which scene's music fits what is on screen. */
  onCue?: (cue: YongmoCue) => void;
}) {
  const { pub, me } = session;
  // Joined into one string so the faces are redrawn only when a name changes.
  const names = pub.seats.map((seat) => seat.name).join("/");
  const faces = useMemo(
    () => yongmoFaces(session.seed, names.split("/")),
    [session.seed, names],
  );
  const name = (seat: number) => pub.seats[seat]?.name ?? "";
  const last = pub.history[pub.history.length - 1];
  // The latest day whose vote was counted, and the latest with a verdict.
  const counted = [...pub.history].reverse().find((day) => day.ballots);
  const judged = [...pub.history].reverse().find((day) => day.judges);
  // Notices already past when this view opened (a rejoined room) are not replayed.
  const [seen, setSeen] = useState(() => ({
    role: pub.phase !== "draw",
    dawn: pub.phase === "draw" ? 0 : (last?.day ?? 0),
    tally: pub.phase === "draw" ? 0 : (counted?.day ?? 0),
    verdict: pub.phase === "draw" ? 0 : (judged?.day ?? 0),
  }));
  // In the order they happened: the vote, its verdict, then the next morning.
  const notice =
    pub.phase === "draw"
      ? ""
      : !seen.role
        ? "role"
        : counted && counted.day > seen.tally
          ? "tally"
          : judged && judged.day > seen.verdict
            ? "verdict"
            : last && last.day > seen.dawn
              ? "dawn"
              : "";
  const dismiss = () =>
    setSeen((value) =>
      notice === "role"
        ? { ...value, role: true }
        : notice === "tally"
          ? { ...value, tally: counted!.day }
          : notice === "verdict"
            ? { ...value, verdict: judged!.day }
            : { ...value, dawn: last!.day },
    );
  const hold = session.hold;
  useEffect(() => hold(notice !== ""), [notice, hold]);
  // A timed room moves on by itself, so its notices do too.
  useEffect(() => {
    if (!notice || !session.deadlineMs) return;
    const timer = setTimeout(dismiss, NOTICE_MS[notice]);
    return () => clearTimeout(timer);
  }, [notice, session.deadlineMs, counted?.day, judged?.day, last?.day]);
  const [menu, setMenu] = useState(false);
  // Leaving a game in progress cannot be taken back (in a room the seat goes
  // to a bot), so it is asked once more. A finished game is left at once.
  const [parting, setParting] = useState(false);
  const askLeave = () => {
    if (pub.phase === "end") return session.leave();
    setMenu(false);
    setParting(true);
  };
  useEffect(() => {
    if (!menu && !parting) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(false);
      setParting(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menu, parting]);

  const [choice, setChoice] = useState(-1);
  const [compose, setCompose] = useState<Compose>("");
  const [claimRole, setClaimRole] = useState<YongmoRole>("commoner");
  const [claimVerdict, setClaimVerdict] = useState<YongmoRole | "clear">(
    "bandit",
  );
  const stage = `${pub.phase}/${pub.day}`;
  useEffect(() => {
    setChoice(-1);
    setCompose("");
  }, [stage]);
  const seconds = useCountdown(pub.phase === "end" ? 0 : session.deadlineMs);

  const alive = pub.alive[me.seat];
  const night = pub.phase === "night" || pub.phase === "draw";
  const acting =
    pub.phase === "night" &&
    alive &&
    !!me.action &&
    me.act === -1 &&
    !session.rested;
  const voting = pub.phase === "vote" && alive && me.vote === -2;
  const answering = pub.phase === "plea" || pub.phase === "judge";
  // The accused's last word is put together the same way as a day's statement.
  const pleading =
    pub.phase === "plea" && me.seat === pub.accused && !pub.pleaded;
  const judging =
    pub.phase === "judge" &&
    alive &&
    me.seat !== pub.accused &&
    me.judge === -1;
  const speaking = (pub.phase === "talk" && alive && !me.spoke) || pleading;
  const plea = answering
    ? pub.speeches.find(
        (speech) =>
          speech.plea && speech.day === pub.day && speech.seat === pub.accused,
      )
    : undefined;
  const claimable = CLAIMABLE.filter((role) => pub.counts[role]);
  const fallen = pub.out.map((entry) => entry.seat);
  const reporting =
    compose === "claim" &&
    (claimRole === "constable" || claimRole === "shaman");
  const targets: number[] = notice
    ? []
    : acting
      ? me.action!.targets
      : voting || (speaking && (compose === "suspect" || compose === "trust"))
        ? pub.alive
            .map((living, seat) => (living && seat !== me.seat ? seat : -1))
            .filter((seat) => seat >= 0)
        : speaking && reporting
          ? claimRole === "shaman"
            ? fallen
            : pub.seats
                .map((_, seat) => seat)
                .filter((seat) => seat !== me.seat)
          : [];
  const chosen = targets.includes(choice) ? choice : -1;

  // What only this seat knows about the others, shown on their sheets.
  const known = useMemo(() => {
    const tags: Record<number, { text: string; bad: boolean }> = {};
    for (const mate of me.mates)
      tags[mate.seat] = {
        text: mate.role === "mole" ? "끄나풀·한패" : "한패",
        bad: true,
      };
    for (const fact of me.facts) {
      if (fact.kind === "probe" || fact.kind === "spy")
        tags[fact.target] ??= {
          text: fact.bandit ? "도적" : "도적 아님",
          bad: fact.bandit,
        };
      else if (fact.kind === "divine")
        tags[fact.target] = {
          text: YONGMO_ROLE_TEXT[fact.role].name,
          bad: fact.role === "bandit" || fact.role === "mole",
        };
      else if (fact.kind === "guard" && fact.saved)
        tags[fact.target] ??= { text: "지켜 냄", bad: false };
    }
    return tags;
  }, [me.facts, me.mates]);
  const claims = useMemo(() => {
    const result: Record<number, YongmoRole> = {};
    for (const speech of pub.speeches)
      if (speech.kind === "claim" && speech.role)
        result[speech.seat] = speech.role;
    return result;
  }, [pub.speeches]);
  const said = useMemo(() => {
    const result: Record<number, string> = {};
    for (const speech of pub.speeches)
      if (speech.day === pub.day)
        result[speech.seat] = yongmoSpeechText(speech, name);
    return result;
  }, [pub.speeches, pub.day]);

  const log = useRef<HTMLOListElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [pub.speeches.length, pub.history.length, counted?.day, judged?.day]);

  // The music follows what is on screen, a notice before the phase behind it.
  const cue: YongmoCue =
    pub.phase === "draw"
      ? "draw"
      : notice === "verdict"
        ? judged!.voted >= 0
          ? "jail"
          : "free"
        : notice === "tally"
          ? counted!.accused >= 0
            ? "plea"
            : "vote"
          : notice === "role"
            ? "night"
            : notice === "dawn"
              ? "day"
              : pub.phase === "end"
                ? pub.winner === "village"
                  ? "free"
                  : "jail"
                : pub.phase === "night"
                  ? "night"
                  : pub.phase === "talk"
                    ? "day"
                    : pub.phase === "vote"
                      ? "vote"
                      : "plea";
  useEffect(() => onCue?.(cue), [cue, onCue]);

  const stageName =
    pub.phase === "night"
      ? "밤"
      : pub.phase === "talk"
        ? "공론"
        : pub.phase === "vote"
          ? "지목"
          : pub.phase === "plea"
            ? "변론"
            : "판결";
  const phaseLabel =
    pub.phase === "draw"
      ? "투전 뽑기"
      : pub.phase === "end"
        ? "판이 끝났소"
        : `${yongmoDayName(pub.day)} ${pub.phase === "night" ? "" : "날 "}${stageName}`;
  // The same, short enough for a narrow top row.
  const phaseShort =
    pub.phase === "draw"
      ? "투전"
      : pub.phase === "end"
        ? "끝"
        : `${pub.day}일 ${stageName}`;
  const say = (speech: YongmoSpeechInput) => {
    if (pleading) session.plead(speech);
    else session.speak(speech);
    setCompose("");
    setChoice(-1);
  };
  const rules = [
    {
      title: "이번 판",
      rows: ROLE_ORDER.filter((role) => pub.counts[role]).map((role) => ({
        label: `${YONGMO_ROLE_TEXT[role].name} ${pub.counts[role]}`,
        content: YONGMO_ROLE_TEXT[role].does,
      })),
    },
    { title: "이기는 길", items: YONGMO_RULE_TEXT },
  ];
  const tally = (rows: { label: string; names: string[] }[], unit: string) => (
    <ul className="yongmo-tally">
      {rows
        .filter((row) => row.names.length)
        .map((row) => (
          <li key={row.label}>
            <b>
              {row.label} {row.names.length}
              {unit}
            </b>
            <span>{row.names.join(", ")}</span>
          </li>
        ))}
    </ul>
  );
  const judgeNames = (day: (typeof pub.history)[number], jail: boolean) =>
    Object.entries(day.judges ?? {})
      .filter(([, said]) => said === jail)
      .map(([seat]) => name(Number(seat)));
  const factLine = (fact: YongmoFact) => {
    const who = name(fact.target);
    if (fact.kind === "divine")
      return `점괘: ${josa(who, "은", "는")} ${josa(YONGMO_ROLE_TEXT[fact.role].name, "이었소", "였소")}`;
    if (fact.kind === "guard")
      return fact.saved
        ? `지킴: ${josa(who, "을", "를")} 습격에서 살려 냈소`
        : `지킴: ${who} 곁은 조용했소`;
    return fact.kind === "probe"
      ? `기찰: ${josa(who, "은", "는")} ${fact.bandit ? "도적이오" : "도적이 아니오"}`
      : `염탐: ${josa(who, "은", "는")} ${fact.bandit ? "도적이오. 이제 한패요" : "도적이 아니오"}`;
  };
  const roleText = me.role ? YONGMO_ROLE_TEXT[me.role] : null;
  // Reporting on someone this seat really looked into starts from the truth.
  const choose = (seat: number) => {
    setChoice(seat);
    if (compose !== "claim" || claimRole !== me.role) return;
    for (const fact of me.facts) {
      if (fact.target !== seat) continue;
      if (fact.kind === "probe")
        setClaimVerdict(fact.bandit ? "bandit" : "clear");
      if (fact.kind === "divine") setClaimVerdict(fact.role);
    }
  };

  return (
    <div
      className={`yongmo-table${night ? " is-night" : ""}`}
      data-phase={pub.phase}
      data-notice={notice || undefined}
    >
      <YongmoScene night={night} />
      <div className="yongmo-top">
        <div className="yongmo-brand">
          <YongmoFullscreenButton />
          <YongmoTitle />
          <InfoHelp
            label="용모파기 놀이 방법"
            className="yongmo-help"
            sections={rules}
          />
        </div>
        <p className="yongmo-phase" role="status">
          <span className="yongmo-phase-long">{phaseLabel}</span>
          <span className="yongmo-phase-short" aria-hidden="true">
            {phaseShort}
          </span>
          {seconds >= 0 && (
            <b className={seconds <= 5 ? "is-late" : ""}>{seconds}초</b>
          )}
        </p>
        <div className="yongmo-top-actions">
          {roleText && (
            <InfoHelp
              label={`내 정체: ${roleText.name}`}
              className="yongmo-mine"
              trigger={
                <>
                  <YongmoEmblem role={me.role as YongmoRole} />
                  <b>{roleText.name}</b>
                </>
              }
              sections={[
                {
                  title: `${roleText.name} · ${roleText.side}`,
                  text: roleText.does,
                  items: me.facts.length
                    ? me.facts.map(
                        (fact) =>
                          `${yongmoDayName(fact.day)} 밤 ${factLine(fact)}`,
                      )
                    : undefined,
                },
              ]}
            />
          )}
          <YongmoSoundButton />
          <button type="button" className="yongmo-leave" onClick={askLeave}>
            나가기
          </button>
          <button
            type="button"
            className="yongmo-tool is-menu"
            aria-label="메뉴"
            aria-expanded={menu}
            onClick={() => setMenu((open) => !open)}
          >
            {yongmoMenuIcon}
          </button>
        </div>
      </div>

      {pub.phase === "draw" ? (
        <div className="yongmo-draw">
          <h2>
            {me.pick === -1 ? "투전 한 장을 뽑으시오" : "패가 정해지고 있소"}
          </h2>
          <ol className="yongmo-strips">
            {pub.slots.map((owner, slot) => (
              <li
                key={slot}
                className={
                  owner < 0
                    ? ""
                    : owner === me.seat
                      ? "is-taken is-mine"
                      : "is-taken"
                }
                style={{ "--lean": slot - (pub.size - 1) / 2 } as CSSProperties}
              >
                <button
                  type="button"
                  data-back={slot % 3}
                  disabled={owner >= 0 || me.pick !== -1 || session.busy}
                  aria-label={
                    owner >= 0
                      ? `${slot + 1}번 투전, ${name(owner)} 뽑음`
                      : `${slot + 1}번 투전 뽑기`
                  }
                  onClick={() => session.pick(slot)}
                >
                  {owner >= 0 && <span>{name(owner)}</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="yongmo-board">
          <ul className="yongmo-seats" data-size={pub.size}>
            {pub.seats.map((seat, index) => {
              const out = pub.out.find((entry) => entry.seat === index);
              const role = pub.roles[index];
              const pickable = targets.includes(index);
              const tag = known[index];
              const body = (
                <>
                  <span className="yongmo-sheet">
                    <YongmoFace face={faces[index]} />
                    {out && (
                      <i className="yongmo-stamp">
                        {out.by === "night" ? "피습" : "하옥"}
                      </i>
                    )}
                    {chosen === index && (
                      <i className="yongmo-pick" aria-hidden="true" />
                    )}
                  </span>
                  <span className="yongmo-name">
                    {seat.name}
                    {index === me.seat && <em>나</em>}
                    {!solo && seat.bot && <em className="is-bot">봇</em>}
                  </span>
                  <span className="yongmo-tags">
                    {role ? (
                      <b
                        className={
                          role === "bandit" || role === "mole" ? "is-bad" : ""
                        }
                      >
                        {YONGMO_ROLE_TEXT[role].name}
                      </b>
                    ) : (
                      <>
                        {claims[index] && (
                          <b className="is-claim">
                            {YONGMO_ROLE_TEXT[claims[index]].name} 자처
                          </b>
                        )}
                        {tag && (
                          <b className={tag.bad ? "is-bad" : "is-good"}>
                            {tag.text}
                          </b>
                        )}
                      </>
                    )}
                  </span>
                  {pub.phase !== "end" && said[index] && (
                    <q key={said[index]}>{said[index]}</q>
                  )}
                </>
              );
              return (
                <li
                  key={index}
                  className={`${out ? "is-out" : ""}${index === me.seat ? " is-me" : ""}${chosen === index ? " is-chosen" : ""}${answering && pub.accused === index ? " is-accused" : ""}`}
                >
                  {pickable ? (
                    <button
                      type="button"
                      aria-pressed={chosen === index}
                      onClick={() => choose(index)}
                    >
                      {body}
                    </button>
                  ) : (
                    <div>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>

          <aside className="yongmo-log" aria-label="공론 기록">
            <h2>공론 기록</h2>
            <ol ref={log}>
              {pub.history.map((day) => (
                <li key={day.day}>
                  <h3>{yongmoDayName(day.day)} 날</h3>
                  <p className="yongmo-event">
                    {day.victim >= 0
                      ? `간밤에 ${josa(name(day.victim), "이", "가")} 습격당했소.`
                      : day.saved
                        ? "간밤의 습격을 의관이 막아 냈소."
                        : "조용한 밤이었소."}
                  </p>
                  {pub.speeches
                    .filter((speech) => speech.day === day.day && !speech.plea)
                    .map((speech, index) => (
                      <p key={index}>
                        <b>{name(speech.seat)}</b>
                        {yongmoSpeechText(speech, name)}
                      </p>
                    ))}
                  {day.ballots && (
                    <p className="yongmo-event">
                      {day.accused >= 0
                        ? `${josa(name(day.accused), "이", "가")} 가장 많이 지목되었소.`
                        : "지목이 한 사람에게 모이지 않았소."}
                    </p>
                  )}
                  {pub.speeches
                    .filter((speech) => speech.day === day.day && speech.plea)
                    .map((speech, index) => (
                      <p key={`plea-${index}`}>
                        <b>{name(speech.seat)}</b>
                        <i>변론</i>
                        {yongmoSpeechText(speech, name)}
                      </p>
                    ))}
                  {day.judges && (
                    <p className="yongmo-event">
                      {`하옥 ${judgeNames(day, true).length}표, 석방 ${judgeNames(day, false).length}표. ${josa(name(day.accused), "을", "를")} ${day.voted >= 0 ? "옥에 가두었소." : "풀어 주었소."}`}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </aside>
        </div>
      )}

      {pub.phase !== "draw" && !notice && (
        <div className="yongmo-panel" aria-live="polite">
          {session.error && <p role="alert">{session.error}</p>}
          {pub.phase === "end" ? (
            <>
              <h2 className={pub.winner === "bandits" ? "is-bad" : ""}>
                {pub.winner === "village"
                  ? "마을이 도적을 모두 잡았소"
                  : "도적이 마을을 차지했소"}
              </h2>
              <p>
                {(me.role === "bandit" || me.role === "mole") ===
                (pub.winner === "bandits")
                  ? "이겼소!"
                  : "졌소."}
              </p>
              <div className="yongmo-buttons">
                {session.again && (
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={session.again}
                  >
                    한 판 더
                  </button>
                )}
                <button type="button" onClick={session.leave}>
                  나가기
                </button>
              </div>
            </>
          ) : speaking ? (
            compose === "" ? (
              <>
                <h2>{pleading ? "최후의 변론을 하시오" : "한마디 하시오"}</h2>
                <div className="yongmo-buttons is-choice">
                  <button type="button" onClick={() => setCompose("suspect")}>
                    수상하오
                  </button>
                  <button type="button" onClick={() => setCompose("trust")}>
                    믿소
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const mine = claimable.includes(me.role as YongmoRole)
                        ? (me.role as YongmoRole)
                        : "commoner";
                      setClaimRole(mine);
                      setClaimVerdict(
                        mine === "shaman" ? "commoner" : "bandit",
                      );
                      setCompose("claim");
                    }}
                  >
                    밝히오
                  </button>
                  <button
                    type="button"
                    disabled={session.busy}
                    onClick={() => say({ kind: "pass" })}
                  >
                    {pleading ? "침묵" : "넘기오"}
                  </button>
                </div>
              </>
            ) : compose === "claim" ? (
              <>
                <h2>무엇이라 밝히겠소?</h2>
                <div className="yongmo-buttons is-choice">
                  {claimable.map((role) => (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={claimRole === role}
                      onClick={() => {
                        setClaimRole(role);
                        setChoice(-1);
                        setClaimVerdict(
                          role === "shaman" ? "commoner" : "bandit",
                        );
                      }}
                    >
                      {YONGMO_ROLE_TEXT[role].name}
                    </button>
                  ))}
                </div>
                {reporting && chosen >= 0 && (
                  <div className="yongmo-buttons is-choice">
                    {(claimRole === "constable"
                      ? (["bandit", "clear"] as const)
                      : ROLE_ORDER.filter(
                          (role) => pub.counts[role] && role !== "shaman",
                        )
                    ).map((verdict) => (
                      <button
                        key={verdict}
                        type="button"
                        aria-pressed={claimVerdict === verdict}
                        onClick={() => setClaimVerdict(verdict)}
                      >
                        {verdict === "clear"
                          ? "도적이 아니오"
                          : verdict === "bandit" && claimRole === "constable"
                            ? "도적이오"
                            : YONGMO_ROLE_TEXT[verdict as YongmoRole].name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={() =>
                      say(
                        reporting && chosen >= 0
                          ? {
                              kind: "claim",
                              role: claimRole,
                              target: chosen,
                              verdict: claimVerdict,
                            }
                          : { kind: "claim", role: claimRole },
                      )
                    }
                  >
                    말한다
                  </button>
                  <button type="button" onClick={() => setCompose("")}>
                    돌아간다
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>
                  {compose === "suspect" ? "누가 수상하오?" : "누구를 믿소?"}
                </h2>
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={chosen < 0 || session.busy}
                    onClick={() => say({ kind: compose, target: chosen })}
                  >
                    {chosen < 0 ? "자리를 고르시오" : `${name(chosen)}, 말한다`}
                  </button>
                  <button type="button" onClick={() => setCompose("")}>
                    돌아간다
                  </button>
                </div>
              </>
            )
          ) : !alive ? (
            <>
              <h2>남은 사람들을 지켜보는 중이오</h2>
              <div className="yongmo-buttons">
                {session.nextLabel && (
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={session.next}
                  >
                    {session.nextLabel}
                  </button>
                )}
                {session.finish && (
                  <button type="button" onClick={session.finish}>
                    결과 바로 보기
                  </button>
                )}
              </div>
            </>
          ) : pub.phase === "night" ? (
            acting ? (
              <>
                <h2>{YONGMO_ACTION_TEXT[me.action!.kind].ask}</h2>
                {Object.entries(me.mateActs).map(([mate, target]) => (
                  <p key={mate}>
                    {`한패 ${josa(name(Number(mate)), "은", "는")} ${josa(name(target), "을", "를")} 골랐소.`}
                  </p>
                ))}
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={chosen < 0 || session.busy}
                    onClick={() => session.act(chosen)}
                  >
                    {chosen < 0
                      ? "자리를 고르시오"
                      : `${name(chosen)} ${YONGMO_ACTION_TEXT[me.action!.kind].verb}`}
                  </button>
                  <button
                    type="button"
                    disabled={session.busy}
                    onClick={() => session.act(-1)}
                  >
                    그냥 보낸다
                  </button>
                </div>
              </>
            ) : me.act >= 0 || session.rested ? (
              <h2>
                {me.act >= 0 && me.action
                  ? `${josa(name(me.act), "을", "를")} ${YONGMO_ACTION_TEXT[me.action.kind].done}`
                  : "날이 밝기를 기다리오"}
              </h2>
            ) : (
              <>
                <h2>
                  {pub.day === 1 && me.mates.length
                    ? `한패: ${me.mates.map((mate) => name(mate.seat)).join(", ")}`
                    : "오늘 밤은 할 일이 없소"}
                </h2>
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={() => session.act(-1)}
                  >
                    밤을 보낸다
                  </button>
                </div>
              </>
            )
          ) : pub.phase === "talk" ? (
            <>
              <h2>공론이 이어지고 있소</h2>
              {session.nextLabel && (
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={session.next}
                  >
                    {session.nextLabel}
                  </button>
                </div>
              )}
            </>
          ) : pub.phase === "vote" ? (
            voting ? (
              <>
                <h2>도적이라 여기는 이를 지목하시오</h2>
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={chosen < 0 || session.busy}
                    onClick={() => session.vote(chosen)}
                  >
                    {chosen < 0 ? "자리를 고르시오" : `${name(chosen)} 지목`}
                  </button>
                  <button
                    type="button"
                    disabled={session.busy}
                    onClick={() => session.vote(-1)}
                  >
                    기권
                  </button>
                </div>
              </>
            ) : (
              <h2>
                {me.vote >= 0
                  ? `${josa(name(me.vote), "을", "를")} 지목했소`
                  : "기권했소"}
              </h2>
            )
          ) : (
            <>
              <h2>
                {pub.phase === "plea"
                  ? `${name(pub.accused)}의 최후의 변론`
                  : judging
                    ? `${josa(name(pub.accused), "을", "를")} 어찌하겠소?`
                    : me.seat === pub.accused
                      ? "처분을 기다리오"
                      : me.judge === 1
                        ? "하옥에 표를 던졌소"
                        : "석방에 표를 던졌소"}
              </h2>
              {(plea || pub.pleaded) && (
                <p className="yongmo-plea">
                  {plea
                    ? yongmoSpeechText(plea, name)
                    : "끝내 아무 말도 하지 않았소."}
                </p>
              )}
              {judging ? (
                <div className="yongmo-buttons">
                  <button
                    type="button"
                    className="is-main"
                    disabled={session.busy}
                    onClick={() => session.judge(true)}
                  >
                    하옥
                  </button>
                  <button
                    type="button"
                    className="is-free"
                    disabled={session.busy}
                    onClick={() => session.judge(false)}
                  >
                    석방
                  </button>
                </div>
              ) : (
                session.nextLabel && (
                  <div className="yongmo-buttons">
                    <button
                      type="button"
                      className="is-main"
                      disabled={session.busy}
                      onClick={session.next}
                    >
                      {session.nextLabel}
                    </button>
                  </div>
                )
              )}
            </>
          )}
        </div>
      )}

      {notice && (
        <div
          className="yongmo-notice"
          role="dialog"
          aria-modal="false"
          aria-label={
            notice === "role"
              ? "내 정체"
              : notice === "dawn"
                ? "아침 소식"
                : notice === "tally"
                  ? "지목 결과"
                  : "판결"
          }
        >
          {notice === "role" && roleText && (
            <div className="yongmo-reveal">
              <figure
                className={`yongmo-role-card${
                  me.role === "bandit" || me.role === "mole" ? " is-bad" : ""
                }`}
              >
                <YongmoRoleArt role={me.role as YongmoRole} />
                <figcaption>
                  <strong>{roleText.name}</strong>
                  <span lang="zh-Hant">{roleText.hanja}</span>
                </figcaption>
              </figure>
              <div className="yongmo-reveal-text">
                <h2>{roleText.side}</h2>
                <p>{roleText.does}</p>
                {me.mates.length > 0 && (
                  <p className="yongmo-secret">
                    한패: {me.mates.map((mate) => name(mate.seat)).join(", ")}
                  </p>
                )}
              </div>
            </div>
          )}
          {notice === "dawn" && last && (
            <div className="yongmo-news">
              <h2>{yongmoDayName(last.day)} 날 아침</h2>
              {last.victim >= 0 ? (
                <>
                  <span className="yongmo-sheet">
                    <YongmoFace face={faces[last.victim]} />
                    <i className="yongmo-stamp">피습</i>
                  </span>
                  <p>{`간밤에 ${josa(name(last.victim), "이", "가")} 습격당했소.`}</p>
                </>
              ) : (
                <p>
                  {last.saved
                    ? "간밤의 습격을 의관이 막아 냈소."
                    : "조용한 밤이었소."}
                </p>
              )}
              {me.facts
                .filter((fact) => fact.day === last.day)
                .map((fact, index) => (
                  <p key={index} className="yongmo-secret">
                    {factLine(fact)}
                  </p>
                ))}
              {me.role === "bandit" &&
                me.contact === last.day &&
                me.mates
                  .filter((mate) => mate.role === "mole")
                  .map((mate) => (
                    <p key={mate.seat} className="yongmo-secret">
                      {`끄나풀 ${josa(name(mate.seat), "이", "가")} 한패로 붙었소.`}
                    </p>
                  ))}
            </div>
          )}
          {notice === "tally" && counted?.ballots && (
            <div className="yongmo-news">
              <h2>{yongmoDayName(counted.day)} 날 지목</h2>
              {counted.accused >= 0 && (
                <span className="yongmo-sheet">
                  <YongmoFace face={faces[counted.accused]} />
                </span>
              )}
              <p>
                {counted.accused >= 0
                  ? `${josa(name(counted.accused), "이", "가")} 최후의 변론에 섰소.`
                  : "지목이 한 사람에게 모이지 않았소."}
              </p>
              {tally(
                pub.seats
                  .map((seat, index) => ({
                    label: seat.name,
                    names: Object.entries(counted.ballots!)
                      .filter(([, target]) => target === index)
                      .map(([voter]) => name(Number(voter))),
                  }))
                  .sort((a, b) => b.names.length - a.names.length),
                "표",
              )}
            </div>
          )}
          {notice === "verdict" && judged?.judges && (
            <div className="yongmo-news">
              <h2>{yongmoDayName(judged.day)} 날 판결</h2>
              <span className="yongmo-sheet">
                <YongmoFace face={faces[judged.accused]} />
                <i
                  className={`yongmo-stamp${judged.voted >= 0 ? "" : " is-free"}`}
                >
                  {judged.voted >= 0 ? "하옥" : "석방"}
                </i>
              </span>
              <p>
                {`${josa(name(judged.accused), "을", "를")} ${judged.voted >= 0 ? "옥에 가두었소." : "풀어 주었소."}`}
              </p>
              {tally(
                [
                  { label: "하옥", names: judgeNames(judged, true) },
                  { label: "석방", names: judgeNames(judged, false) },
                ],
                "표",
              )}
            </div>
          )}
          <button
            type="button"
            className="yongmo-notice-close"
            autoFocus
            onClick={dismiss}
          >
            {notice === "role"
              ? "알겠소"
              : notice === "tally"
                ? counted!.accused >= 0
                  ? "변론으로"
                  : "밤으로"
                : pub.phase === "end"
                  ? "결말 보기"
                  : notice === "dawn"
                    ? "공론으로"
                    : "밤으로"}
          </button>
        </div>
      )}

      {menu && (
        <div
          className="yongmo-notice yongmo-menu"
          role="dialog"
          aria-modal="false"
          aria-label="메뉴"
        >
          <div className="yongmo-news">
            <div className="yongmo-buttons">
              <YongmoSoundButton labelled />
              <button type="button" onClick={askLeave}>
                나가기
              </button>
            </div>
            <dl className="yongmo-rules">
              {rules[0].rows!.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.content}</dd>
                </div>
              ))}
            </dl>
            <ul className="yongmo-rules">
              {YONGMO_RULE_TEXT.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="yongmo-notice-close"
            autoFocus
            onClick={() => setMenu(false)}
          >
            닫기
          </button>
        </div>
      )}
      {parting && (
        <div
          className="yongmo-notice yongmo-parting"
          role="alertdialog"
          aria-modal="false"
          aria-label="나가기 확인"
        >
          <div className="yongmo-news">
            <h2>판에서 나가겠소?</h2>
            <div className="yongmo-buttons is-choice">
              <button type="button" autoFocus onClick={() => setParting(false)}>
                머문다
              </button>
              <button
                type="button"
                className="is-main"
                onClick={() => {
                  setParting(false);
                  session.leave();
                }}
              >
                나간다
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
