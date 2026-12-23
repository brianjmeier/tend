ID: QA-11
Status: done
Landed: 45f96ee1b
Type: bug
Created: 2026-12-23
Project: self-testing

# A journey starts whatever holds its port, and says why when it cannot

**Why**: A journey picks a free port, and another program can take it first. If
that program holds it on every address, or never answers, the start fails
after 15 seconds without trying another port. A start whose Tend is killed
says only "ended with null".

**What**: The journey looks at the page only once its own Tend says where it serves.
A start that ends says how it ended.

**How to verify**: hold the port with a program that answers and with one that stays silent:
both start on another port within two seconds. Kill the Tend as it starts: the
message names the signal.
