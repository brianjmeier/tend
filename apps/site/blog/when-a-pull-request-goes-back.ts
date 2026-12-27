import { text } from "../frame";
import { timeline } from "../releases/visuals";

export const slug = "when-a-pull-request-goes-back";
export const date = "2026-12-27";
export const title = "When a pull request goes back";
export const summary =
  "Tend asked for the same review twice. Here’s how we found it, how the rule changed, and what a model checker could and couldn’t tell us about the fix.";

const repository = "https://github.com/brianjmeier/tend";
const source = (path: string, label: string) =>
  `<a href="${repository}/blob/b150bc2fc80711a8d73bee49ee1d20bf9615787e/${path}">${label}</a>`;
const code = (caption: string, lines: string) =>
  `<figure class="code"><figcaption>${caption}</figcaption><pre tabindex="0"><code>${text(lines)}</code></pre></figure>`;

const thereAndBack = timeline({
  title: "One pull request goes from A to B and back to A",
  lanes: [
    {
      label: "0.0.25",
      moments: [
        { commit: "A", what: "Review sent", then: "Tend remembers A" },
        { commit: "B", what: "Review sent", then: "Tend remembers only B" },
        {
          commit: "A",
          what: "Review sent again",
          then: "A looks new",
          mark: "wrong",
        },
      ],
    },
    {
      label: "Now",
      moments: [
        { commit: "A", what: "Review sent", then: "Tend remembers A" },
        { commit: "B", what: "Review sent", then: "Tend remembers A and B" },
        {
          commit: "A",
          what: "Nothing to send",
          then: "A is already done",
          mark: "right",
        },
      ],
    },
  ],
});

const earlyRequest = timeline({
  title: "The author returns to A and asks for another look",
  lanes: [
    {
      label: "With only the first fix",
      moments: [
        {
          commit: "A",
          what: "The request arrives",
          then: "GitHub’s list doesn’t show the first review yet",
        },
        {
          commit: "A",
          what: "Tend uses it up",
          then: "It’s spent on round 0, which is already finished",
          mark: "wrong",
        },
        {
          commit: "A",
          what: "The first review appears",
          then: "Round 1 could start, but no request is left",
          mark: "wrong",
        },
      ],
    },
    {
      label: "Now",
      moments: [
        {
          commit: "A",
          what: "The request arrives",
          then: "GitHub’s list doesn’t show the first review yet",
        },
        {
          commit: "A",
          what: "Tend leaves it alone",
          then: "Round 0 is finished, so there’s nothing to start",
        },
        {
          commit: "A",
          what: "The first review appears",
          then: "The request starts round 1",
          mark: "right",
        },
      ],
    },
  ],
});

const outcomes = [
  "Accepted",
  "Marked as posted",
  "Refused",
  "Retry allowed",
  "Unclear",
];
const histories = `<figure class="histories">
  <figcaption>What happened to A’s review in 25 histories, on the code just before the fix</figcaption>
  <table>
    <thead><tr><td></td>${outcomes.map((b) => `<th scope="col"><span>B: ${b.toLowerCase()}</span></th>`).join("")}</tr></thead>
    <tbody>${outcomes
      .map(
        (a, row) =>
          `<tr><th scope="row">A: ${a.toLowerCase()}</th>${outcomes
            .map((_, column) =>
              row < 2 && column < 2
                ? '<td class="wrong">Repeat</td>'
                : row === 2 || row === 3
                  ? '<td class="again">Retry</td>'
                  : "<td>Once</td>",
            )
            .join("")}</tr>`,
      )
      .join("")}</tbody>
  </table>
</figure>`;

const layers = [
  { across: 1, down: 1, what: "Nothing reviewed", sum: "1" },
  { across: 4, down: 3, what: "One commit reviewed", sum: "3 × 4" },
  { across: 12, down: 8, what: "Two commits, in order", sum: "6 × 4 × 4" },
  {
    across: 24,
    down: 16,
    what: "Three commits, in order",
    sum: "6 × 4 × 4 × 4",
  },
];
const states = `<figure class="states">
  <figcaption>All 493 states, one dot each</figcaption>
  <ol>${layers
    .map(({ across, down, what, sum }) => {
      const dots = Array.from(
        { length: across * down },
        (_, i) =>
          `<circle cx="${(i % across) * 10 + 5}" cy="${Math.floor(i / across) * 10 + 5}" r="3.4"/>`,
      ).join("");
      return `<li><svg aria-hidden="true" width="${across * 10}" height="${down * 10}" viewBox="0 0 ${across * 10} ${down * 10}">${dots}</svg><strong>${across * down}</strong><span>${what}</span><code>${sum}</code></li>`;
    })
    .join("")}</ol>
</figure>`;

const none = '<span class="none">nothing</span>';
const commit = (name: string) => `<b>${name}</b>`;
const trace = `<figure class="trace">
  <figcaption>The counterexample, with the list of earlier receipts taken away</figcaption>
  <ol>${[
    { step: "Start", rule: none, tally: none },
    { step: "A is reviewed", rule: commit("A"), tally: commit("A") },
    {
      step: "B is reviewed",
      rule: commit("B"),
      tally: commit("A") + commit("B"),
    },
  ]
    .map(
      ({ step, rule, tally }, i) => `
    <li${i === 2 ? ' class="wrong"' : ""}><strong>${step}</strong>
      <dl><dt>The rule has</dt><dd>${rule}</dd><dt>The tally has</dt><dd>${tally}</dd></dl>
      <span>${i === 2 ? "They disagree about A. The checker stops here." : "They agree."}</span>
    </li>`,
    )
    .join("")}</ol>
</figure>`;

export const body = `
<p>You open a pull request and someone reviews it. You push a change, and they review that too. Then you decide the first version was better, so you move the branch back to it. If the same person sent you the same review of the same commit again, you’d wonder what happened.</p>
<p>People don’t do that, because they remember. In Tend, an agent called the Reviewer reviews pull requests, and Tend has to do the remembering. In version 0.0.25, its memory was one review deep.</p>
<p>This is the story of how we noticed, and of a tool called a model checker that helped us trust the fix. You don’t need to have used one. We’ll also be plain about what it didn’t do, starting with this: it wasn’t the model checker that found the bug.</p>

<h2>It started as a rewrite</h2>
<p>We weren’t looking for duplicate reviews. We were asking whether to rewrite Tend’s daemon, the process that keeps your agents running, in a different programming language.</p>
<p>We built enough of it to find out. The new version ran a real agent through the existing app. Whether it was faster depended on the workload, and keeping two runtimes in step meant describing the same rules twice. We paused there, and kept the daemon we had.</p>
<p>What we took from it was a better way to look for bugs. Running the two versions side by side showed us things our tests had missed. In one experiment we interrupted two writes to a saved conversation at every byte, 394 positions in all, and opened it again. Our existing code lost the next entry at 388 of them, while all 32 tests we had for it passed. The repair was small, and it didn’t need a new language.</p>
<p>So we changed the question. Instead of “which language is safer?”, we asked “how do we check the code we already have?”</p>

<h2>What a model checker does</h2>
<p>A test follows one path. You choose the steps, run them and look at the result. If a bug needs an order of events you didn’t think of, the test won’t find it.</p>
<p>With a model checker, you describe three things: where things start, what can happen next, and a rule that must always hold. The checker tries every possible next thing, then every next thing after that. It remembers each situation it has seen, so it doesn’t repeat itself. It ends when nothing new is left, or when the rule breaks. If the rule breaks, it shows you the steps that led there.</p>
<p>TLA+ is a well-known language for writing these descriptions. We used <a href="https://github.com/aidenybai/tla-ts">tla-ts</a>, which checks TLA+ and can also translate TypeScript into it. That second part matters to us. Our model can import the function Tend runs, so we aren’t checking a copy that might drift away from it.</p>
<p>Two early experiments taught us to be careful with it.</p>
<ul>
<li><strong>A pass can mean nothing was checked.</strong> On one of our first tries, the tool reported success after exploring zero states. Our runner now fails unless the number of states, and the number of times each action changed something, are exactly what we worked out ourselves.</li>
<li><strong>A model only knows the code inside it.</strong> We had six models of small decisions, such as whether a stopped agent may use a tool. We put eight mistakes into the code that <em>calls</em> those decisions, all at once. All six models still passed. Ordinary tests of the callers caught the mistakes, one by one.</li>
</ul>

<h2>A, then B, then A again</h2>
<p>By then we had a large set of fixes ready to land, and every check we had run was green. But reviewers kept finding bugs just outside the models. So before landing, we stopped to ask which promises nothing had checked yet, and gave that question to a fresh set of agents whose job was to prove us wrong.</p>
<p>One of the promises was simple. Each commit gets one review, unless you ask for another. The first scenario they wrote against it went like this. A review of commit A goes out. The pull request moves to B, and B gets a review. Then the branch moves back to A. We expected Tend to send two reviews. It sent three.</p>
<p>Two details make this possible. First, it has to be the same commit, for example after a force push. A revert makes a new commit, and that should get a fresh look. Second, Tend also reads GitHub’s list of reviews, and normally that shows A is done. In this scenario, the list doesn’t show A’s review when the branch comes back. We simulated that gap. We haven’t measured how often it happens on GitHub.</p>
${thereAndBack}
<p>One failing scenario tells you there’s a bug. To see its shape, the agents wrote out every combination. A review can end in five ways:</p>
<ul>
<li>GitHub <strong>accepts</strong> it.</li>
<li>Tend loses track of it, and a person checks GitHub and <strong>marks it as posted</strong>.</li>
<li>GitHub <strong>refuses</strong> it.</li>
<li>GitHub answers with a server error, so we can’t tell whether the review was saved, and a person <strong>allows a retry</strong>.</li>
<li>The same error, but nobody has decided yet, so it’s still <strong>unclear</strong>.</li>
</ul>
<p>Five ways for A and five for B make 25 histories. Each one ends by going back to A. We ran them on the code we were about to ship, which still had the single memory of 0.0.25, with a simulated GitHub that counts the requests. We didn’t run all 25 on 0.0.25 itself, because it had no way to mark a review as posted or allow a retry. We did run the plain A, B, A case there, and it sent A’s review twice.</p>
${histories}
<p>Sending A again isn’t always wrong. If GitHub refused it, or you allowed a retry, a second try is what you want. But in four of the 25, Tend repeated a review that was already done. They sit together in one corner, where <em>both</em> reviews were settled. If B’s review was refused or left in doubt, A was still remembered. It took a finished review of B to make Tend forget A.</p>

<h2>One slot, then one per commit</h2>
<p>That corner points straight at the cause. Tend kept a single “last review posted” for each pull request, and asked whether it matched.</p>
${code(
  "The check in 0.0.25",
  `if (isAt(was.posted, at.head, at.round))
  return refused("invalid", ALREADY_POSTED);`,
)}
<p>Here <code>head</code> is the commit. The <code>round</code> is how many of Tend’s own reviews GitHub already shows for that commit. The first review is round 0. When you ask for another look after that review is visible, you’re asking for round 1. When B’s review was posted, it replaced A’s in <code>was.posted</code>, and A looked new.</p>
<p>Now Tend keeps a receipt for each commit until the pull request closes. The newest one stays where it was, and the others move to a list. A finished round also closes every round below it. In the code, <code>receiptAt</code> finds the receipt for a commit.</p>
${code(
  `From ${source("toolkits/reviewers/receipts.ts", "receipts.ts")}`,
  `export const settled = (was: Settlements, head: string, round: number) =>
  (receiptAt(was, head)?.posted.round ?? -1) >= round;

export const recordPost = (
  was: Settlements,
  posted: PostedAt,
  confirmedAttempt: string | null,
) => {
  const earlierPosts = was.earlierPosts.filter(
    (one) => one.posted.head !== posted.head,
  );
  if (was.posted && was.posted.head !== posted.head)
    earlierPosts.push({
      posted: was.posted,
      confirmedAttempt: was.confirmedAttempt,
    });
  return { posted, confirmedAttempt, earlierPosts };
};`,
)}
<p>With that change, all 25 histories passed. A second review at the same commit still went out when someone really asked for one.</p>

<h2>A model small enough to finish</h2>
<p>These few lines are a good fit for a model checker. They’re small, they don’t talk to anything, and what matters is the order in which things happen.</p>
<p>Our model has three commits, A, B and C. For each one, four things can happen. Its first review is settled, or its next round is, and either GitHub’s reply or a person confirms it. That makes 12 actions.</p>
${code(
  `Shortened from ${source("tooling/reliability/formal/rounds.tla.ts", "rounds.tla.ts")}`,
  `import { recordPost, settled, receiptAt }
  from "../../../toolkits/reviewers/receipts";

export const postA = () => { finish("A", 0, false); };
export const markA = () => { finish("A", 0, true); };
export const laterA = () => { finish("A", 1, false); };
export const markLaterA = () => { finish("A", 1, true); };
// The same four for B and for C.

export const retained = () =>
  saved.earlierPosts.length <= 2 &&
  correct("A", a, markedA) &&
  correct("B", b, markedB) &&
  correct("C", c, markedC);`,
)}
<p>Each action goes through a small helper, <code>finish</code>. It asks Tend’s <code>settled</code> whether that round is already done, and if it isn’t, calls Tend’s <code>recordPost</code>. The model does that asking itself. Whether the rest of Tend always asks first is a question for the tests.</p>
<p>The helper also updates a tally of its own, <code>a</code>, <code>b</code> and <code>c</code>, which holds the highest round finished for each commit. The tally is so simple that you can check it by reading it.</p>
<p><code>retained</code> is the rule that must always hold. It asks Tend’s functions about every commit and compares the answers with the tally. Finished rounds must be closed, the next round must be open, and the receipt must still say who confirmed it.</p>

<h2>What 493 and 1,848 mean</h2>
<p>The checker reports 493 states and 1,848 transitions. Those numbers sound like a score, but they only tell you how big this model is.</p>
<p>A <strong>state</strong> is everything the model remembers at one moment: which commits have been reviewed, in what order they were last settled, up to which round, and who confirmed each one. A reviewed commit can be in one of four conditions, because there are two rounds and two ways to confirm. You can count the rest by hand.</p>
${states}
<p>A <strong>transition</strong> is one thing happening that changes the state. Of the 1,848, 492 review a commit for the first time and 1,356 move a reviewed commit on to its next round.</p>
<p>The number we care about most is zero. That’s how many states were still waiting to be explored when the checker finished. Within this model, there’s no order of events left to try.</p>

<h2>One counterexample, step by step</h2>
<p>A check that can’t fail isn’t worth much, so we break the rule on purpose. In a throwaway copy, we made <code>recordPost</code> forget the earlier receipts, just as 0.0.25 did. The checker stopped after 14 states and gave us three words: <code>initial</code>, <code>postA</code>, <code>postB</code>.</p>
${trace}
<ol>
<li>At the start, nobody has reviewed anything. The rule and the tally agree.</li>
<li>A’s review is settled. Both remember A at round 0.</li>
<li>B’s review is settled. The tally remembers A and B. The rule remembers only B. Asked about A’s round 0, it answers that it’s still open.</li>
</ol>
<p>Notice what’s missing. The branch never goes back to A. Our test had to return to A to see the extra review, which is the symptom. The model stops one step earlier, at the moment A is forgotten.</p>

<h2>Why three commits?</h2>
<p>Our first model had only A and B, and 41 states. It caught all five mistakes we planted in it. We still added C, because with two commits you can’t tell “remembers every earlier commit” from “remembers one earlier commit”.</p>
<p>While writing this post, we tried exactly that mistake. We changed the list to keep a single earlier receipt and ran everything again.</p>
<div class="wide"><table>
<thead><tr><th>What we ran</th><th>What it said about the mistake</th></tr></thead>
<tbody>
<tr><td>The review histories, 35 tests</td><td>All passed</td></tr>
<tr><td>The Reviewer’s own tests, 370 of them</td><td>All passed</td></tr>
<tr><td>The model with two commits, 41 states</td><td>Passed</td></tr>
<tr><td>The model with three commits</td><td><strong>Failed after A, B, C</strong></td></tr>
</tbody>
</table></div>
<p>That’s the clearest case we have for the model. It’s also a reminder that every bound hides something. A list that kept only <em>two</em> earlier receipts would pass our three-commit model, and we checked that it does. We picked three because it separates one from many. We haven’t proved that three is enough for every mistake.</p>
<p>It also shows a gap in our tests. The model needs a separate tool, so it doesn’t run with every change. A test with three commits would.</p>

<h2>What the model couldn’t see</h2>
<p>With the small model passing, one of the reviewing agents read the code around it and found a second failure. This one was in our unfinished fix and never in a release. The old code would have sent A’s review again instead.</p>
<p>This time the author goes back to A and <em>does</em> want another look. They ask for one, but GitHub’s list still doesn’t show A’s first review. Tend counts zero reviews, so it takes the request to be about round 0. That round is already finished. The request is used up, and when the first review finally appears, nothing is left to start round 1.</p>
${earlyRequest}
<p>The first bug sent a review nobody asked for. This one would have dropped a review somebody did ask for. The model can’t see it, because the model has no requests in it. It begins after Tend has decided which review it’s dealing with.</p>
<p>So this rule has a test of its own. It expects one new assignment and exactly three reviews, in order: A at round 0, B at round 0 and A at round 1. The same audit then found two more problems with the 493-state model passing. A button offered to start a review that was already finished, and an unfinished review of B stayed open after the branch returned to A. Both are fixed, and tests cover them.</p>

<h2>Who answers which question</h2>
<div class="wide"><table>
<thead><tr><th>Question</th><th>What answers it</th></tr></thead>
<tbody>
<tr><td>Do finished rounds stay closed, and later ones open, in any order?</td><td>The model, for three commits and two rounds</td></tr>
<tr><td>Does Tend ask that rule at the right moments, with late replies, old buttons and early requests?</td><td>The review histories and the Reviewer’s tests, with a simulated GitHub</td></tr>
<tr><td>Did GitHub receive this review?</td><td>Neither</td></tr>
</tbody>
</table></div>
<p>The last row isn’t a gap we can close with more states. If Tend stops just before a review is sent, or just after GitHub accepts it, what’s saved on your machine looks the same. So Tend doesn’t guess. It shows the review as unconfirmed, and you choose <strong>Mark as posted</strong> or <strong>Allow retry</strong> once you’ve looked at GitHub. If you allow a retry and the first one did arrive, there can still be two.</p>

<h2>Where it ended</h2>
<p>We began by asking for a safer language and ended with a 47-line TypeScript file, a model you can read in a few minutes, and a longer list of things we know we haven’t proved. The fix is <a href="${repository}/pull/467">pull request 467</a>. It reached our main branch inside a larger one, <a href="${repository}/pull/466">466</a>, and is part of <a href="/releases/0.1.0">Tend 0.1.0 Alpha</a>.</p>
<p>We don’t plan to model everything. We’ll reach for a model when a rule is small, when a few things can happen to it in many orders, and when getting it wrong would bother someone. And we’ll keep the tests next to it, because the tests found the real bugs, and the model caught a planted one they missed.</p>
<p>To run the checks yourself, start with the histories:</p>
${code("In a clone of Tend, with Bun 1.5.0", "bun install --frozen-lockfile\nbun test ./tooling/reliability/formal/reviews.test.ts")}
<p>The model needs tla-ts 0.0.26, installed somewhere outside the repository. ${source("docs/agents/formal-reliability.md", "Our notes on formal verification")} explain how to run it, and list the bounds of every check we run this way.</p>
`;
