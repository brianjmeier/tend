ID: LEASE-1
Status: done
Landed: 6fa97b360f
Type: bug
Created: 2026-12-25
Project: leases
Reports: 4ff8955b854ade9bf73863324bda12225c85efca4a6e2d5567235d671b9471f5, c48ecba0d792ae1037ee8f102f894f4e481394ac4645e0c220d9ca8efb9632c1, 47ed18fe3b8b09cc4608b2bd231fb2047f3dbac2e1c19da2fb60598086d37d5f, 4d7b6640f3fdc900b6738e0b22bb9d70adc80707bb8a9ce2eef9688ffa886596

# A lease is in use while its Tendy works

**Why**: Leasehold failed a database on a taken port, stopped browsers for
memory they share, and never freed an idle database. Its own fixes need a
newer pin here, and a word from Tend that means what it says: Tend calls a
lease used while its Tendy isn't resting, which includes waiting on an
unanswered ask, and says nothing while a garden's automations are off.

**What**:

- Tend pins the Leasehold that holds the fixes and packs its new files.
- Tend says that a lease is in use only while its Tendy is at work, and says
  so whatever the garden's automations are.
- A Tendy hears that its project changed since its database was made. Asking
  for another kind of database never deletes data without saying so first.

**How to verify**:

- A Tendy waits on an ask past the idle limit: its database is freed with
  its data kept, and comes back when the Tendy asks.
- A Tendy at work for hours without touching its database keeps it.
