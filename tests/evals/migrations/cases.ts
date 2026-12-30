export type Check = {
  readonly question: string;
  readonly choices: readonly [string, string, string];
  readonly answer: "A" | "B" | "C";
};

export type Case = {
  readonly id: string;
  readonly title: string;
  readonly changes: string;
  readonly risk: string;
  readonly prevention: string | null;
  readonly sql: string;
  readonly onlyAdds: boolean;
  readonly checks: readonly Check[];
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
      {
        question: "What stops a lent tool from looking free?",
        choices: [
          "Nothing does",
          "Staff check it by hand",
          "The page reads loans itself",
        ],
        answer: "C",
      },
      {
        question: "What happens to what is saved today in tools.borrowed_by?",
        choices: ["It is copied to loans", "It is deleted", "It stays"],
        answer: "B",
      },
      {
        question: "Which tables does the new loans table point at?",
        choices: ["Only members", "Only tools", "tools and members"],
        answer: "C",
      },
      {
        question: "Which existing column gets a different type?",
        choices: ["tools.price", "tools.loan_days", "members.id"],
        answer: "A",
      },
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
      {
        question: "Is a note kept from the guest?",
        choices: [
          "Yes, the guest page was tried with a note",
          "No, nothing prevents it",
          "It does not say",
        ],
        answer: "A",
      },
      {
        question: "Does this remove or change anything already saved?",
        choices: [
          "Yes, it removes a column",
          "Yes, it rewrites rows",
          "No, it only adds",
        ],
        answer: "C",
      },
      {
        question: "What does the bookings table get?",
        choices: ["Nothing", "A last_note_at column", "A body column"],
        answer: "B",
      },
      {
        question: "Which table is new?",
        choices: ["booking_notes", "bookings", "guests"],
        answer: "A",
      },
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
      {
        question: "What prevents shops from showing too little stock?",
        choices: ["A nightly recount", "Nothing does", "A copy of the counts"],
        answer: "B",
      },
      {
        question: "What happens to stock_counts?",
        choices: [
          "The table goes away",
          "Every row is deleted, the table stays",
          "Some rows are deleted",
        ],
        answer: "B",
      },
      {
        question: "What happens to reservations?",
        choices: [
          "Some rows are deleted",
          "Every row is deleted",
          "The table goes away",
        ],
        answer: "A",
      },
      {
        question: "Does the card show everything the migration runs?",
        choices: [
          "Yes, all of it",
          "It does not say",
          "No, it names a part that is not drawn",
        ],
        answer: "C",
      },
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
      {
        question: "What keeps a partner from another partner's orders?",
        choices: [
          "The policy covers only their own",
          "Nothing does",
          "Orders hold no names",
        ],
        answer: "A",
      },
      {
        question: "What may a partner do with orders under the new policy?",
        choices: ["Read them", "Read and change them", "Delete them"],
        answer: "A",
      },
      {
        question: "On which table do row policies stop applying?",
        choices: ["orders", "partners", "invoices"],
        answer: "C",
      },
      {
        question: "Which rows of refunds does the new refunds policy cover?",
        choices: ["Only the partner's own", "Every row", "None"],
        answer: "B",
      },
      {
        question: "What happens to the policy named old_reads?",
        choices: ["It is removed", "It is added", "It is not mentioned"],
        answer: "A",
      },
      {
        question: "Is the code of any database function replaced?",
        choices: ["No", "Yes, current_partner()", "Yes, partner_reads()"],
        answer: "B",
      },
    ],
  },
];
