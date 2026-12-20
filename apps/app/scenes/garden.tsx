import { useEffect, useRef, useState } from "react";
import { fakeClient } from "../../../packages/client/src/fake";
import { tendyAsks } from "../../../packages/view/src/asks";
import type { Acts, AskView, Data } from "../../../packages/view/src/index";
import type { Clock } from "../../../packages/world/src/index";
import { useAnswering } from "../src/asks/answering";
import { Sprite } from "../src/face/sprite";
import { Icon } from "../src/kit/icons";
import { FERN, MOSS, PLOTMATE_NAME, SPRIG } from "./decide";
import { practice } from "./hero";
import { Connections } from "./connections";

const response = "HTTP/1.1 429 Too Many Requests\nRetry-After: 30";
const message = "Too many requests. Try again in 30 seconds.";
const garden = practice(true);
const scales = [67, 75, 100, 125, 150] as const;
const fit = scales.indexOf(100);

type Place = "Home" | "Plotmate" | "Sprig" | "Moss" | "Fern" | "Release";
type Outcome = "open" | "waiting" | "merging" | "merged";

const outcomeOf = (
  ask: AskView | undefined,
  working: boolean,
  approved: boolean,
): Outcome => {
  if (ask) return "open";
  if (working) return "merging";
  return approved ? "merged" : "waiting";
};

const explanation = (outcome: Outcome): string => {
  if (outcome === "merged")
    return "The rate limit is in. The release still needs the 429 message from Moss.";
  if (outcome === "merging")
    return "Fern is merging the rate limit while Moss writes the 429 message.";
  if (outcome === "waiting")
    return "Fern will wait for Moss to finish the 429 message before merging the rate limit.";
  return "The release needs both the rate limit and the 429 message. Fern can merge the code now or wait for Moss to finish the message.";
};

function GardenDetail({
  first,
  outcome,
  close,
}: {
  readonly first: Place;
  readonly outcome: Outcome;
  readonly close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [place, visit] = useState(first);
  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [place]);
  const link = (next: Place, label: string) => (
    <button type="button" className="garden-entry" onClick={() => visit(next)}>
      <Icon name="sprout" size={18} />
      {label}
      <Icon name="chevron_r" size={16} />
    </button>
  );
  return (
    <dialog
      className="garden-detail"
      ref={dialog}
      aria-labelledby="garden-title"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
    >
      <div>
        <header>
          {place !== "Home" && (
            <button
              type="button"
              className="garden-back"
              onClick={() => visit(place === "Plotmate" ? "Home" : "Plotmate")}
            >
              <Icon name="left" size={17} />
              {place === "Plotmate" ? "Home" : "Plotmate"}
            </button>
          )}
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="x" size={20} />
          </button>
        </header>
        <h2 key={place} ref={heading} tabIndex={-1} id="garden-title">
          {place}
        </h2>
        {place === "Home" && (
          <>
            <p>
              Home is your first garden. Every other garden grows inside it.
              Open Plotmate to see the Tendies working on its release.
            </p>
            {link("Plotmate", "Plotmate · Practice garden")}
          </>
        )}
        {place === "Plotmate" && (
          <>
            <p>
              Each Tendy has a garden of its own. Here’s how their work fits
              together in Plotmate.
            </p>
            {link("Sprig", "Sprig · Rate limits")}
            {link("Moss", "Moss · 429 page copy")}
            {link("Fern", "Fern · Merge #41")}
          </>
        )}
        {place === "Sprig" && (
          <>
            <p>
              Sprig’s change limits how many requests each API key can make.
              When a key hits its limit, the server tells the app how long to
              wait.
            </p>
            <pre>
              <code>{response}</code>
            </pre>
            <p>
              The app can try again in 30 seconds. Moss is writing the message
              people will see.
            </p>
            {link("Moss", "See the 429 page")}
          </>
        )}
        {place === "Moss" && (
          <>
            <p>
              Moss is turning the server’s response into a helpful message.
              Here’s what the person sees when the server asks them to wait 30
              seconds.
            </p>
            <blockquote>{message}</blockquote>
            <p>Until the copy is ready, people get a generic error.</p>
            {link("Sprig", "See the response from Sprig’s code")}
          </>
        )}
        {(place === "Release" || place === "Fern") && (
          <>
            <p>{explanation(outcome)}</p>
            <div className="release-path">
              {link("Sprig", "Sprig · Server response")}
              <pre>
                <code>{response}</code>
              </pre>
              <Icon name="down" size={20} />
              {link("Moss", "Moss · Message to the user")}
              <blockquote>{message}</blockquote>
            </div>
            <p>
              In this practice garden, your answer only changes the example.
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}

function Choice({
  ask,
  decide,
  replayed,
}: {
  readonly ask: AskView;
  readonly decide: Acts;
  readonly replayed: boolean;
}) {
  const { pick, pressed } = useAnswering(ask, decide);
  const question = ask.questions[0]!;
  return (
    <>
      <h2>{question.words}</h2>
      <p>One approval and green checks.</p>
      <div className="practice-actions">
        {question.options.map((option, at) => (
          <button
            type="button"
            key={option.key}
            autoFocus={replayed && at === 0}
            disabled={pressed !== null}
            aria-label={option.label}
            aria-description={option.consequence}
            onClick={() => pick(0, option.label)}
          >
            <span>{option.label}</span>
            <small>
              {option.label === "Now"
                ? "Merge as it is"
                : "Wait for the 429 copy"}
            </small>
          </button>
        ))}
      </div>
    </>
  );
}

function Trial({
  clock,
  replay,
  replayed,
}: {
  readonly clock: Clock;
  readonly replay: () => void;
  readonly replayed: boolean;
}) {
  const [data, show] = useState<Data>(garden.first);
  const [place, visit] = useState<Place | null>(null);
  const [approved, approve] = useState(false);
  const [size, setSize] = useState(fit);
  const [minimum, setMinimum] = useState<number>(scales[0]);
  const level = Math.max(minimum, scales[size]!);
  const viewport = useRef<HTMLDivElement>(null);
  const [client] = useState(() =>
    fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: garden.script(
        { show, press: () => {}, tell: () => {}, bring: () => {} },
        clock,
      ),
    }),
  );
  const ask = tendyAsks(data, FERN, clock.now())[0];
  const fern = data.tendies.find((one) => one.id === FERN)!;
  const sprig = data.tendies.find((one) => one.id === SPRIG)!;
  const moss = data.tendies.find((one) => one.id === MOSS)!;
  const outcome = outcomeOf(ask, fern.state.kind === "working", approved);
  const decide: Acts = async (act) => {
    if (act.kind !== "answer") return;
    const choice = act.replies[0];
    approve(choice?.kind === "picked" && choice.labels.includes("Now"));
    await client.call("asks.answer", {
      ask: act.ask,
      version: act.version,
      replies: act.replies,
    });
  };
  useEffect(() => {
    const room = viewport.current!;
    const fitToScreen = () => {
      const floor = parseFloat(
        getComputedStyle(room).getPropertyValue("--board-min"),
      );
      if (room.clientWidth > 0 && Number.isFinite(floor))
        setMinimum(Math.min(100, Math.ceil((100 * floor) / room.clientWidth)));
      room.scrollLeft = (room.scrollWidth - room.clientWidth) / 2;
    };
    const observer = new ResizeObserver(fitToScreen);
    observer.observe(room);
    fitToScreen();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const room = viewport.current!;
    room.scrollLeft = (room.scrollWidth - room.clientWidth) / 2;
  }, [level]);
  return (
    <>
      <nav className="garden-path" aria-label="Gardens">
        <button type="button" onClick={() => visit("Home")}>
          <Icon name="home" size={20} />
          Home
        </button>
        <Icon name="chevron_r" size={18} />
        <button type="button" onClick={() => visit("Plotmate")}>
          {PLOTMATE_NAME}
        </button>
        <span>
          <Icon name="sprout" size={18} />
          Practice garden
        </span>
      </nav>
      <div className="flow-viewport" ref={viewport}>
        <div className="flow-scale" style={{ width: level + "%" }}>
          <div className="garden-flow">
            <Connections />
            <button
              type="button"
              data-task="sprig"
              title="See the rate limit response"
              onClick={() => visit("Sprig")}
            >
              <Sprite palette="home" size="seated" pose="quiet" ahead={0} />
              <span>
                {sprig.name} · Rate limits
                <strong data-done={outcome === "merged"}>
                  {outcome === "merged" ? "#41 merged" : "#41 in review"}
                </strong>
              </span>
            </button>
            <button
              type="button"
              data-task="moss"
              title="See the message people will get"
              onClick={() => visit("Moss")}
            >
              <Sprite palette="role-1" size="seated" pose="working" ahead={0} />
              <span>
                {moss.name} · 429 page copy<strong>Working</strong>
              </span>
            </button>
            <button
              type="button"
              data-task="release"
              title="See why the release is blocked"
              onClick={() => visit("Release")}
            >
              <span>
                Release<strong>Blocked</strong>
              </span>
            </button>
            <div className="decision">
              <img
                className="peeking"
                alt=""
                src="tendy/peek.webp"
                width="1056"
                height="704"
              />
              <section
                className="fern-ask"
                aria-live="polite"
                aria-atomic="true"
              >
                <button
                  type="button"
                  className="fern-name"
                  title="See the decision in context"
                  onClick={() => visit("Fern")}
                >
                  <Sprite
                    palette="role-2"
                    size="seated"
                    pose="attentive"
                    ahead={0}
                  />
                  {fern.name}
                  {ask && " needs you"}
                </button>
                {ask ? (
                  <Choice ask={ask} decide={decide} replayed={replayed} />
                ) : (
                  <>
                    <h2>{fern.line}</h2>
                    <p>{explanation(outcome)}</p>
                    <div className="practice-actions">
                      <button type="button" onClick={replay}>
                        <Icon name="retry" size={18} />
                        Try again
                      </button>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
      <div className="garden-tools">
        <div role="group" aria-label="Board zoom">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={level <= minimum || size === 0}
            onClick={() => setSize(size - 1)}
          >
            <Icon name="minus" size={20} />
          </button>
          <output>{level}%</output>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={size === scales.length - 1}
            onClick={() => setSize(scales.findIndex((next) => next > level))}
          >
            <Icon name="plus" size={20} />
          </button>
          <button type="button" onClick={() => setSize(fit)}>
            <Icon name="fit" size={19} />
            Fit
          </button>
        </div>
        <a href="#see" data-comments="">
          <Icon name="comment" size={20} />
          Comments
        </a>
      </div>
      {place !== null && (
        <GardenDetail
          first={place}
          outcome={outcome}
          close={() => visit(null)}
        />
      )}
    </>
  );
}

export function PracticeGarden({ clock }: { readonly clock: Clock }) {
  const [round, again] = useState(0);
  return (
    <Trial
      key={round}
      clock={clock}
      replayed={round > 0}
      replay={() => again(round + 1)}
    />
  );
}
