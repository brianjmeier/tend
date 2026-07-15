# Tend canvas prototype

This is a design-only prototype for the context canvas and independent session
windows. It uses local fixtures and does not import, call, or persist through
the Tend daemon.

Run it from the project root with the system Python installation:

~~~sh
python3 -m http.server 4781 --bind 127.0.0.1 --directory prototype
~~~

Then open `http://localhost:4781/`.

The default screen is the living canvas. Open session rows to create independent
windows. The maximize, minimize, and close icons control only the window; closing
a window does not stop its simulated session. Drag a session row onto another
context to move it, or use its archive icon to remove it from the active canvas.

Additional review states are linked from **Settings**:

- multiple session windows
- focused session
- disconnected retained canvas
- actionable context load errors
- many contexts and sessions

Prototype-only actions such as creating contexts, starting sessions, moving, and
archiving are ephemeral and intentionally do not imply production behavior.
