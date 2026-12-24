# Lyfe

A planner for tasks, notes, calendar and follow-ups. Plain HTML, CSS and
JavaScript, with no build step and no packages.

Run it from the root of the site, because it shares files with `/aero/` and
`/assets/`:

```
python -m http.server 4173
# then open http://localhost:4173/lyfe/
```

## What is where

| File | What it does |
|---|---|
| `index.html` | The page: header, the add field, sign-in screen |
| `boot.js` | Sets light or dark before the first paint, installs the service worker |
| `when.js` | Reads dates, times and repeats out of plain text |
| `desk.js` | The add field, Today, the calendar, reordering, and loading Aero |
| `app.js` | Storage, undo, sync, every other view, dialogs, search, keyboard |
| `cloud.js` | Sign-in and sync through Supabase, and the merge used by tabs and devices |
| `aero-core.js`, `aero-knowledge.js` | What Aero may read, its memory, and imported chats |
| `people.html`, `connect.js`, `connect.css` | People and follow-ups |
| `connect.html`, `network.js`, `network.css` | Lyfe Connect: signed posts |
| `styles.css`, `identity.css`, `desk.css` | The app, the sign-in screen, Aero's chat |
| `sw.js` | Opens Lyfe without a connection |

Aero's planner and conversation are in `/aero/`. Lyfe loads them the first time
Aero is opened, so both pages show the same Aero.

## Where data lives

Everything is in the browser's `localStorage`:

| Key | What it holds |
|---|---|
| `lyfe.v1` | Guest work |
| `lyfe.cloud.<account>` | The full copy of a signed-in account on this device |
| `lyfe.sync.<account>` | What this device and the account last agreed on |
| `lyfe.people.1.<one of the first two keys>` | People and follow-ups. Never synced |
| `<key>.damaged` | A save that could not be read, kept aside |

The shape of `lyfe.v1` has not changed. Tasks may carry these newer fields, which
older versions ignore and keep: `kind` ("event"), `endTime`, `repeat`, `series`,
`repeatFrom`, `rank`, `rankIn`, `ringAt`, `updatedAt`.

Rules the code keeps to:

- Two tabs or two devices that both changed something are merged item by item. A
  deletion only counts if the other side left the item alone.
- A push to the account only lands if the account still holds the revision this
  device last saw. Otherwise it merges first.
- Every removal can be undone. Every value is checked when it is read, so one bad
  value cannot blank the app.
- If the browser is out of space, a bar says so until a save works again.

Limits: a browser gives a site about five million characters, so photos in notes
add up. Reminders ring only while Lyfe is open.

## Changing files

When you change a `.js` or `.css` file, raise its `?v=` in every page that uses it
and in `sw.js`, and raise `CACHE` in `sw.js`. `tests/shell.test.js` fails if they
disagree.

## Tests

```
node lyfe/tests/when.test.js     # dates, times and repeats, in seven time zones
node lyfe/tests/shell.test.js    # pages, service worker and Aero name the same files
node lyfe/cloud.test.js          # sign-in gateway and merging
node lyfe/aero-core.test.js      # what Aero may read, memory, allowed actions
python lyfe/tests/guest_flow.py  # the whole guest flow in Chrome, needs Playwright
```

`tests/when.phrases.js` has three lists. `aside` was written first and kept aside
while the parser was built: 40 of its 42 phrases were read correctly on the first
run. The other lists were used to build it.
