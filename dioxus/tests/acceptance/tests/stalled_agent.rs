//! Brian, 2026-11-03: typing to a stalled agent is just another message. Stalled is a turn still
//! running whose program has gone silent, so plain words go into that turn and reach the program,
//! with the words that were already waiting when it stalled going first.

use acceptance::{Daemons, Scenario, check, steps};
use futures::FutureExt;
use futures::future::BoxFuture;
use tend_programs::{Delivery, Mode, Step};
use tend_wire::r#gen::types::SessionsAwaitInputSessionUntil as Until;
use tend_wire::next::{self, SessionOf, WorkState};

const WAITING: &str = "the refund step needs the ledger too";
const WORDS: &str = "try the second endpoint first";
const SILENCE: std::time::Duration = std::time::Duration::from_mins(15);

const A_MESSAGE_REACHES_A_STALLED_AGENT: Scenario = Scenario { name: "a_message_reaches_a_stalled_agent", groups: &[], needs: &[], run: a_message_reaches };

fn a_message_reaches<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "builder").await;
        steps::until(&person, &s, Until::Alive).await;
        steps::commands_hold(d, 0);
        d.program(0).play(vec![Step::Run("make build".to_owned())]);
        steps::prompt(&person, &s, "build the refund step").await;
        steps::until(&person, &s, Until::Running).await;
        steps::prompt(&person, &s, WAITING).await;

        let mut stalled = false;
        for _ in 0..1000 {
            d.clock().advance(SILENCE);
            tokio::task::yield_now().await;
            let now = person.call::<next::SessionsState>(&SessionOf { session: s.clone() }).await.unwrap_or_else(|error| panic!("{error:?}"));
            stalled = matches!(now, WorkState::Stalled { .. });
            if stalled {
                break;
            }
        }
        assert!(stalled, "the silent turn never stalled");

        steps::prompt(&person, &s, WORDS).await;

        let steered: Vec<String> = d
            .program(0)
            .deliveries()
            .into_iter()
            .filter(|delivery| matches!(delivery, Delivery { mode: Mode::Steer, .. }))
            .map(|delivery| delivery.text)
            .collect();
        assert_eq!(steered, [WAITING, WORDS], "the words never reached its program");
        let said = steps::transcript(&person, &s).await;
        assert_eq!(steps::mentions(&said, WORDS), 1, "the chat shows the words once");
        assert_eq!(steps::mentions(&said, WAITING), 1, "the chat shows the waiting words once");

        steps::commands_run(d, 0);
    }
    .boxed()
}

#[test]
fn a_message_reaches_a_stalled_agent() {
    check(&A_MESSAGE_REACHES_A_STALLED_AGENT, Daemons::one);
}
