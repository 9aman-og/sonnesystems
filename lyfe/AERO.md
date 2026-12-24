# Aero in Lyfe

Aero is the assistant in Lyfe. It suggests changes and makes none until the
person accepts them. Its interface, planner and tests are in `/aero/`. This file
covers the parts that live here.

EOS-F1 and Sonne WM are separate research projects. None of their code is used.

## What Aero may read

`aeroContextPack()` in `app.js` gathers the sources that are switched on in
Settings: Today, Tasks, Notes, People, Gmail, Profile and imported chats. A source
that is off is left out. `aero-core.js` limits how much of each source is passed on.

## Memory

A memory is something the person asked Aero to remember and then accepted, or
typed in Settings. Each one can be read and removed there. Memories are part of the
Lyfe data and of the backup file.

## Imported chats

`aero-knowledge.js` reads ChatGPT and Gemini exports, text and Markdown. They are
stored in this browser only, in IndexedDB, and are not in the backup or the
account. `tests/aero-knowledge.test.html` checks this in a browser.

## Models

1. The built-in planner answers first and needs no model.
2. Ollama, on the person's own computer, only if chosen in Settings.
3. A cloud model through Groq, only for approved signed-in accounts that switch it
   on. It receives the typed message and the date, nothing else.

If a model does not answer, Aero says so and the built-in planner still works.
