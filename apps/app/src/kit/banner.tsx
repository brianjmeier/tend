import type { ReactNode } from "react";

import { cx, Icon, type IconName } from "./icons";
import { Loader } from "./loader";
import { Press } from "./primitives";

export const STANDING_LOOK =
  "border-b border-line bg-paper-deep px-3 text-ui text-ink in-data-[notices]:rounded-card in-data-[notices]:border in-data-[notices]:bg-card";

export type BannerPress = {
  readonly label: string;
  readonly icon: IconName;
  readonly onPress: () => void;
};

export function Banner({
  children,
  press,
}: {
  readonly children: ReactNode;
  readonly press: BannerPress;
}) {
  return (
    <StandingBanner tone="lost" busy={false} title={null} presses={[press]}>
      {children}
    </StandingBanner>
  );
}

export type StandingTone = "warn" | "lost";

function StandingGlyph({
  tone,
  busy,
}: {
  readonly tone: StandingTone;
  readonly busy: boolean;
}) {
  if (tone === "lost") return <Icon name="x" size={14} />;
  return busy ? <Loader /> : <Icon name="clock" size={14} />;
}

export function StandingBanner({
  tone,
  busy,
  title,
  presses,
  children,
}: {
  readonly tone: StandingTone;
  readonly busy: boolean;
  readonly title: string | null;
  readonly presses: readonly BannerPress[];
  readonly children: ReactNode;
}) {
  return (
    <div
      role={tone === "lost" ? "alert" : "status"}
      title={title ?? undefined}
      aria-busy={busy}
      className={cx(STANDING_LOOK, "py-[6px]")}
    >
      <div className="flex items-start gap-[10px]">
        <span
          className={cx(
            "inline-flex h-6 flex-none items-center",
            tone === "lost" ? "text-red" : "text-amber",
          )}
        >
          <StandingGlyph tone={tone} busy={busy} />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-[10px] gap-y-1.5">
          <span className="min-w-0 flex-[1_1_16rem] py-0.5">{children}</span>
          {presses.map((press) => (
            <Press
              key={press.label}
              kind="quiet"
              icon={press.icon}
              onClick={press.onPress}
            >
              {press.label}
            </Press>
          ))}
        </div>
      </div>
    </div>
  );
}
