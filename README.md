# Sonne Systems

The public website for [Sonne Systems](https://sonnesystems.com), and home of [Lyfe](https://sonnesystems.com/lyfe/).

Paste your meeting notes into Lyfe. Aero, the assistant inside it, lists who promised what and by when, and adds nothing until you approve it.

## What is here

| Path | Page |
| --- | --- |
| `index.html` | Home |
| `product.html` | What Lyfe and Aero do |
| `lyfe/`, `aero/`, `aerodeck/` | The app |
| `research.html`, `research/` | Research, Sonne WM and EOS-F1 |
| `papers.html` | Papers and reports |
| `devices/` | Design studies. None has been built as a product |
| `releases/` | Downloads. Files keep the names they were first published under |
| `scripts/sync_navigation.py` | Writes the shared header and footer into every page |
| `scripts/checks.py` | Checks links, names, metadata and release checksums |

Old addresses redirect to the current pages.

## Run it

The site is static and has no build step.

```sh
python -m http.server 4180 --bind 127.0.0.1
```

Open http://localhost:4180/.

## Check it

```sh
python scripts/checks.py
node tests/aero.cjs
node lyfe/aero-core.test.js
node lyfe/cloud.test.js
```

Contact: [aman@sonnesystems.com](mailto:aman@sonnesystems.com)
