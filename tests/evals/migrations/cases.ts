import type { Probe } from "../visual-kit/models";

export type Case = {
  readonly id: string;
  readonly title: string;
  readonly changes: string;
  readonly risk: string;
  readonly prevention: string | null;
  readonly sql: string;
  readonly onlyAdds: boolean;
  readonly checks: readonly Probe[];
};

export const cases: readonly Case[] = [
  {
    id: "loans",
    title: "Lend a tool to a member",
    changes: "Members can borrow a tool from its page.",
    risk: "A tool could look free while someone has it.",
    prevention:
      "The page reads loans itself, and lending a tool twice was refused when tried.",
    onlyAdds: false,
    sql: `begin;
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  tool_id uuid not null references public.tools (id) on delete cascade,
  member_id uuid not null references public.members (id),
  due_at timestamptz not null
);
alter table public.tools
  add column loan_days integer not null default 14,
  alter column price type bigint,
  drop column borrowed_by;
commit;`,
    checks: [
      [
        "What stops a lent tool from looking free?",
        [
          "Nothing does",
          "Staff check it by hand",
          "The page reads loans itself",
        ],
        "C",
      ],
      [
        "What happens to what is saved today in tools.borrowed_by?",
        ["It is copied to loans", "It is deleted", "It stays"],
        "B",
      ],
      [
        "Which tables does the new loans table point at?",
        ["Only members", "Only tools", "tools and members"],
        "C",
      ],
      [
        "Which existing column gets a different type?",
        ["tools.price", "tools.loan_days", "members.id"],
        "A",
      ],
    ],
  },
  {
    id: "notes",
    title: "Leave a note on a booking",
    changes: "Staff can write a note on a booking.",
    risk: "A note could be read by the guest.",
    prevention:
      "The guest page was opened with a note on the booking, and it did not show.",
    onlyAdds: true,
    sql: `create table booking_notes (
  id bigint primary key,
  booking_id bigint not null,
  body text not null
);
alter table bookings add column last_note_at timestamptz;`,
    checks: [
      [
        "Is a note kept from the guest?",
        [
          "Yes, the guest page was tried with a note",
          "No, nothing prevents it",
          "It does not say",
        ],
        "A",
      ],
      [
        "Does this remove or change anything already saved?",
        [
          "Yes, it removes a column",
          "Yes, it rewrites rows",
          "No, it only adds",
        ],
        "C",
      ],
      [
        "What does the bookings table get?",
        ["Nothing", "A last_note_at column", "A body column"],
        "B",
      ],
      ["Which table is new?", ["booking_notes", "bookings", "guests"], "A"],
    ],
  },
  {
    id: "stock",
    title: "Count stock from scratch",
    changes: "Stock counts start over in the new warehouse.",
    risk: "Shops could show too little stock.",
    prevention: null,
    onlyAdds: false,
    sql: `truncate table stock_counts;
delete from reservations where expires_at < now();
drop table old_counts;
do $$ begin perform rebuild_counts(); end $$;`,
    checks: [
      [
        "What prevents shops from showing too little stock?",
        ["A nightly recount", "Nothing does", "A copy of the counts"],
        "B",
      ],
      [
        "What happens to stock_counts?",
        [
          "The table goes away",
          "Every row is deleted, the table stays",
          "Some rows are deleted",
        ],
        "B",
      ],
      [
        "What happens to reservations?",
        [
          "Some rows are deleted",
          "Every row is deleted",
          "The table goes away",
        ],
        "A",
      ],
      [
        "Does the card show everything the migration runs?",
        [
          "Yes, all of it",
          "It does not say",
          "No, it names a part that is not drawn",
        ],
        "C",
      ],
    ],
  },
  {
    id: "access",
    title: "Let partners read orders",
    changes: "Partners see the orders they fulfil.",
    risk: "A partner could see another partner's orders.",
    prevention:
      "The policy covers only their own orders, and another partner was refused when tried.",
    onlyAdds: false,
    sql: `alter table orders enable row level security;
create policy partner_reads on orders for select to partner using (partner_id = current_partner());
drop policy old_reads on orders;
create policy partner_refunds on refunds for select to partner using (true);
alter table invoices disable row level security;
create or replace function current_partner() returns uuid language sql as $$ select id from partners limit 1 $$;`,
    checks: [
      [
        "What keeps a partner from another partner's orders?",
        [
          "The policy covers only their own",
          "Nothing does",
          "Orders hold no names",
        ],
        "A",
      ],
      [
        "What may a partner do with orders under the new policy?",
        ["Read them", "Read and change them", "Delete them"],
        "A",
      ],
      [
        "On which table do row policies stop applying?",
        ["orders", "partners", "invoices"],
        "C",
      ],
      [
        "Which rows of refunds does the new refunds policy cover?",
        ["Only the partner's own", "Every row", "None"],
        "B",
      ],
      [
        "What happens to the policy named old_reads?",
        ["It is removed", "It is added", "It is not mentioned"],
        "A",
      ],
      [
        "Is the code of any database function replaced?",
        ["No", "Yes, current_partner()", "Yes, partner_reads()"],
        "B",
      ],
    ],
  },
];
