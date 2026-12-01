ID: AFTER-146
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Three tests of the client over real HTTP fail once beside another suite

**Why**: 30 Nov (FD-R299): in one whole-suite run, with another suite running on the machine, three tests in `packages/client/src/real.test.ts` failed together: a page's words came back as "what came back is not JSON", and two tests of the line of changes got "the line of changes answered 401" where one expects a line that does not decode and the other the daemon's own why. The file passes alone (three runs) and the whole shared step passed twice after. A test that fails once and passes on a rerun is a defect, never load (FD-R186).

**What**: The three tests pass every time, or the fault they show in the client is fixed.

**How**: Each test serves on a port the system picks and the client reads the answer's body; in the failing run the status was right for one test and the body was not readable, and one test got a status its own stand-in never gives. Find who answered: a stand-in that outlived its test, a body read twice, or a port given to two servers. Fix the cause, never the limit.

## Comments

2026-12-01: the stand-in daemons of real.test.ts bound every address, so another server bound to 127.0.0.1 on the same port answered the client in their place (a 401, words that are not JSON); they now bind 127.0.0.1, which refuses any later server on that port, and a test holds that.
2026-12-01: second round: the five other test files without a hostname serve on unix sockets, and every TCP stand-in and production server already binds loopback; the real client's "daemon that is not there" scenes now dial port 0, which no server can listen on, instead of a port just freed.
2026-12-01: on main (FD-R305), after the whole suite on the joined head. The program that took the port in the one failing run was never identified.
