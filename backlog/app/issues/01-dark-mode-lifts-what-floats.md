ID: APP-1
Status: done
Landed: c517b4a51f
Type: task
Created: 2026-12-25
Project: app
Reports: 9f7a37df6a89f4815a86d88f02fb1dcbabb1567746c98d8d8fae2a8780ad8c37

# In dark mode what floats is lighter than what it floats over

**Why**: Menus, tips and dialogs had a card's fill in dark mode and relied
on a shadow that hardly shows. Two small texts were too faint, and a chosen
dark look began light.

**What**:

- The design system owns one lighter step for whatever floats, and a test
  holds it.
- The last look is kept on the device and used before the first paint.

**How to verify**:

- Open a menu over a card in dark mode: it is lighter than the card, and its
  text passes 4.5:1.
- With Dark chosen on a light system, no light frame shows while Tend
  starts.
