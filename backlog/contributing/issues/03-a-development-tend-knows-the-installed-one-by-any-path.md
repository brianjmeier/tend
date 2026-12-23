ID: CONTRIB-3
Status: done
Landed: 8c6e3e105
Type: bug
Created: 2026-12-23
Project: contributing

# A development Tend knows the installed one by any path

**Why**: A Tend in development refuses to use the installed Tend's socket. It
compares the text of the path, so a link, other letter case or a changed
`HOME` gets past it.

**What**: It compares the real files, and looks at the home of the account as well
as `HOME`.

**How to verify**: point it at a stand-in for the installed socket through a link, in other
letter case and with another `HOME`: each is refused.
