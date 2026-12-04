ID: FRAME-34
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-02
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# A refused setting says why once, and keeps what was typed

**Why**

Found on the design look of AFTER-192's pictures, 1 Dec: when Settings
refuses a value, the refusal under the field repeats the setting's whole
label before saying why, so the label is read twice, and the box goes
back to the last accepted value, so the person cannot see or correct
what they typed. Both are main's, shared by every setting.

**What**

- The refusal says only why the value was refused; the label stands
  once, above the field.
- The box keeps the refused value until the person changes it or leaves
  the field.

**How**

In the settings page's shared field and the words the daemon's refusal
carries; one fix for every setting.

**How it is proved**

A test on the settings page with a value the daemon refuses: the label
appears once, the box holds what was typed. Pictures at 1440 light and
dark and 390 with touch.
