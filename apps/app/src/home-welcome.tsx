import { Sprite } from "./face/sprite"
import { cx, Icon } from "./kit/icons"
import { Loader } from "./kit/loader"
import { FOCUS_RING, Press } from "./kit/primitives"
import { ProgramMark } from "./kit/program-mark"
import { TendMark } from "./kit/wordmark"

export type WelcomeState =
  | { readonly kind: "waiting" }
  | { readonly kind: "looking" }
  | { readonly kind: "starting"; readonly program: string }
  | { readonly kind: "choose"; readonly programs: readonly { readonly adapter: string; readonly called: string }[] }
  | { readonly kind: "missing" }
  | { readonly kind: "failed"; readonly why: string }

type WelcomeProps = {
  readonly state: WelcomeState
  readonly onPick: (adapter: string) => void
  readonly onRetry: () => void
  readonly onManual: () => void
}

function NextStep({ state, onPick, onRetry, onManual }: WelcomeProps) {
  if (state.kind === "looking" || state.kind === "starting") {
    return (
      <p role="status" className="m-0 flex items-center justify-center gap-2 text-body text-muted">
        <Loader />
        <span>{state.kind === "looking" ? "Looking for agent programs on this computer…" : `Starting Home with ${state.program}…`}</span>
      </p>
    )
  }
  if (state.kind === "waiting") {
    return (
      <div className="flex flex-col items-center gap-4">
        <p role="status" className="m-0 text-body text-muted">Checking for an existing Home before starting a new one…</p>
        <Press kind="quiet" icon="machine" onClick={onManual}>Review machines</Press>
      </div>
    )
  }
  if (state.kind === "choose") {
    return (
      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mx-auto mb-4 px-0 text-body">Which program should Tendy use?</legend>
        {state.programs.map(({ adapter, called }) => (
          <button key={adapter} type="button" onClick={() => onPick(adapter)}
            className={cx("press-feedback flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 text-left text-body font-medium hover:border-accent hover:bg-accent-wash", FOCUS_RING)}>
            <ProgramMark kind={adapter} size={20} />
            <span className="min-w-0 flex-1">{called}</span>
            <Icon name="chevron_r" size={17} />
          </button>
        ))}
      </fieldset>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {state.kind === "missing" ? (
        <p role="status" className="m-0 text-body text-muted">No supported program found on this computer.</p>
      ) : (
        <p role="alert" className="m-0 whitespace-pre-wrap text-body text-red">{state.why}</p>
      )}
      <div className="flex flex-wrap justify-center gap-2 [&>button]:min-h-11 [&>button]:px-4">
        <Press kind="primary" icon="retry" onClick={onRetry}>Try again</Press>
        <Press kind="quiet" icon="settings" onClick={onManual}>Set up manually</Press>
      </div>
    </div>
  )
}

export function HomeWelcome(props: WelcomeProps) {
  return (
    <main data-app="" className="flex min-h-full flex-col bg-paper bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[22px_22px] pt-[max(16px,var(--safe-area-inset-top))] pr-[max(20px,var(--safe-area-inset-right))] pb-[max(24px,var(--safe-area-inset-bottom))] pl-[max(20px,var(--safe-area-inset-left))] text-ink">
      <div className="-ml-2 self-start text-accent-text"><TendMark /></div>
      <section className="mx-auto my-auto flex w-full max-w-[460px] flex-none flex-col items-center pt-5 pb-12 text-center [overflow-wrap:anywhere]">
        <div className="relative -mb-3 flex">
          <Sprite palette="home" size="big" pose="quiet" ahead={0} />
        </div>
        <div className="w-full rounded-[28px] border border-line bg-card px-5 pt-6 pb-6 shadow-card sm:px-8 sm:pb-8">
          <h1 className="m-0 font-hand text-[clamp(36px,5vw,46px)] leading-tight font-semibold">Meet Tendy</h1>
          <p className="mt-1 mb-6 text-prose text-muted">Tendy can help you set up Home.</p>
          <NextStep {...props} />
        </div>
      </section>
    </main>
  )
}
