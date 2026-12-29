# Everything Tend runs is a resource

Databases, browsers, servers, heavy commands and agents all take cores and
memory from one machine. Today each has a toolkit, settings and rules of its
own, and each new limit became a feature of one kind. One toolkit, Resources,
owns the queue and the limits for all of them. A kind only says how it starts,
how Tend knows that it has ended, and what can keep it to a limit.

## The model

- **Kind**: database, browser, server, command, agent. It is data. No queue,
  limit or setting is written for one kind.
- **Most at once**, for each kind, as today.
- **Most for each one**, in cores and memory, where something can keep it to
  that. Not set unless the person sets it. Most at once times most for each is
  the most a kind takes, so there is no third number for a whole kind.
- **One queue.** Something starts when its kind has room and the machine has.
  Whether the machine has room is measured: load for each core, and free
  memory on Linux. It is never guessed from what a kind might use, since most
  databases and agents sit idle.
- **The limits belong to a machine.** They are set once for each machine, from
  any seat that may change that machine's settings, and no garden has its own.

## Rules

1. What runs is never ended or paused to make room for something else.
2. Nobody waits for the machine for longer than five minutes. Something else
   can keep it full for hours.
3. Whoever asked first is first, whatever it asked for.
4. A turn the person starts does not wait. Only turns that Tendies start do.
5. The place an agent holds never holds back what that agent asks for.
6. While the switch is off, a command costs one look at the setting.

## What keeps one to its limit

| Kind            | Cores                    | Memory                               |
| --------------- | ------------------------ | ------------------------------------ |
| Database        | Docker, once it is built | Docker, which may end it             |
| Browser, server | nothing yet              | stopped when it takes more, as today |
| Command, agent  | nothing yet              | nothing yet                          |

A setting is offered only where something keeps to it.

## Measured

On 2 cores, in Linux groups like those of a linked machine:

- A database held to a quarter of the cores: agents beside it were done after
  3.1 s in place of 5.2 s, the database after 16.0 s in place of 6.7 s. Tend's
  own delay stayed under 2 ms either way. A limit on cores leaves them unused
  once the others are done, so it is offered and not set.
- Ten jobs, all at once or four at a time: all done after about the same time,
  half of them after 3.7 s in place of 5.8 s, the average 17 % sooner. So the
  queue does the work.

## Steps

1. **Built in Leasehold, not pinned in Tend yet.** Leasehold: `full` (load for each
   core, free memory) from the host, one line over all pools, and `cores` and
   `memoryMb` for a database. Until Tend pins that commit, a full machine holds
   nothing back and those two limits do nothing.
2. **Done.** Tend: the Resources toolkit owns the switch, most at once, idle limits and
   limits for each one, all set for a machine. Databases, Browsers and Servers
   keep their tools and what is particular to them. Heavy commands goes. What
   the person chose before is carried over, and an old name is answered with the
   new one. Tend says with every call to Leasehold when the machine is full. The
   limits stand under Resources in Settings, for each machine.
3. **Open.** Tend: agents. A rested program is stopped when memory is short, in place of
   "Stop a rested Tendy's program". Turns that Tendies start wait in the queue.

Each step lands alone and leaves Tend working.

## Decided

- Only Home's limits are carried over to a machine. Home hears once which
  gardens held their own, since those no longer count.
- When a machine is full is not a setting until it has been measured on a busy
  linked machine. It starts at a load of 1.5 for each core and 1 GB free.
- A machine linked later starts with the defaults.
- A limit for each one is a number, and 0 means none.
- Settings of a garden that are no limits, such as the program that builds a database,
  stand under Roles and toolkits, apart from the limits of a machine.
- A Tendy's promise lasts ten minutes longer while the switch is on: five that a full
  machine can hold it back, and the rest for late ones that start before it.
