import { useState } from "react";

import { isApproval } from "../../../../../../packages/protocol/src/index";
import { askViewOf } from "../../../../../../packages/view/src/asks";
import { pathTo } from "../../../../../../packages/view/src/fill";
import { callsReach } from "../../../../../../packages/view/src/snooze";
import { CallCard } from "../../../asks/call-card";
import { Skipping } from "../../../asks/skip";
import { SaidSettings } from "../../../asks/said-settings";
import { useOffered } from "../../../kit/offered";
import { tendyIn, type Live } from "../../live";
import { useSettingsPort } from "../../settings-port";
import { ProposalDecision } from "../decision/decision";
import { MoreSheet, WaitsCount } from "../more/more";
import { PressButton } from "../../../kit/press-button";

const approvalsFor = ({ data, here }: Live, saves: boolean) => {
  const proposals = data.asks.filter(isApproval);
  if (proposals.length === 0) return [];
  const above = new Set(pathTo(data, here).map((one) => one.id));
  return proposals.flatMap((call) => {
    if (call.wants.kind === "look" && !saves) return [];
    const owner = tendyIn(data, call.from);
    if (!owner || !callsReach(data, here, owner.id)) return [];
    if (
      !above.has(owner.id) &&
      !pathTo(data, owner.id).some((one) => one.id === here)
    )
      return [];
    return [{ call, owner }];
  });
};

// The sheet reads the original requests. It never adds a question, changes
// the board in view, or grants a garden access to another garden's asks. The
// daemon tells a garden of an answer given here only when a Tendy above it asked.
export function Approvals({ live }: { readonly live: Live }) {
  const [open, setOpen] = useState(false);
  const offered = useOffered();
  const settings = useSettingsPort();
  const pending = approvalsFor(live, offered.saveCode);
  if (!open && pending.length === 0) return null;
  return (
    <>
      <PressButton
        look="plain"
        glyph="inbox"
        word="Approvals"
        aria-label={`Approvals, ${pending.length} waiting`}
        onPress={() => setOpen(true)}
      >
        <WaitsCount waits={pending.length} />
      </PressButton>
      {open && (
        <MoreSheet
          word="Approvals"
          onClose={() => setOpen(false)}
          held={
            <Skipping.Provider value={null}>
              <div className="flex w-full min-w-0 flex-col gap-3">
                {pending.length === 0 && (
                  <p role="status" className="m-0 py-3 text-ui text-muted">
                    No approvals waiting.
                  </p>
                )}
                {pending.map(({ call, owner }) => {
                  const view = askViewOf(live.data, owner, call, live.now);
                  if (view.wants.kind === "look")
                    return (
                      <CallCard
                        key={call.id}
                        call={view}
                        onAct={live.act}
                        rows={null}
                        opens={false}
                      />
                    );
                  if (
                    (!offered.readSettings || settings.kind === "none") &&
                    view.questions.some((q) => q.settings !== null)
                  )
                    return (
                      <div
                        key={call.id}
                        className="min-w-0 rounded-card border border-line bg-card p-3.5"
                      >
                        <CallCard
                          call={view}
                          onAct={live.act}
                          rows={SaidSettings}
                          opens={false}
                        />
                      </div>
                    );
                  return (
                    <ProposalDecision key={call.id} live={live} view={view} />
                  );
                })}
              </div>
            </Skipping.Provider>
          }
        />
      )}
    </>
  );
}
