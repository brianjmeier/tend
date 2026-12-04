ID: MEM-07
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# A machine seen by no read

**Why**: memories are kept on the keeper's machine, and a read asks every machine the reading machine remembers. A machine is remembered when it is on the roster during a read there (`memory.recall`, `memory.snapshot`'s memories part, or the `memory.near` source). A Tendy that is started on another machine, keeps memories and ends between two reads leaves memories nobody asks for. The toolkit SDK has no list of linked machines to read instead.

**What**: either the SDK hands toolkits the linked machines (`MachineEntry`, what `machines.held` reads), or core tells toolkit code when a machine joins the roster. Then memory asks every linked machine.

## Comments
