# mnemo frontend

React + TypeScript + Vite frontend for mnemo.

## Run

For the full workflow, run the local backend from the repository root in one terminal:

```bash
python3 -m scripts.azure_tts_server
```

Then run the frontend in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`. The backend listens on `127.0.0.1:8766` and is required for TTS audio, AI enrichment, and Anki-sync audio generation. The frontend itself can still run without it.

## Checks

```bash
npm run build
npm run lint
```

## First Run

The app fetches `public/cedict.json` and loads it into browser IndexedDB. The
initial load may take a little while. Later visits use the local cached copy.

The IndexedDB database is named `mnemo`; it contains the dictionary, known-word
store, local card drafts, and metadata. It is local to the current browser
profile and origin.

## AnkiConnect

Anki must be open with AnkiConnect enabled. Add the Vite origin to AnkiConnect's
CORS list:

```json
"webCorsOriginList": [
  "http://localhost",
  "http://localhost:5173"
]
```

On macOS, the configuration is usually:

```text
~/Library/Application Support/Anki2/addons21/2055492159/config.json
```

Restart Anki after changing the configuration. The app uses `deckNames`,
`modelNames`, `modelFieldNames`, `cardsInfo`, `notesInfo`, and `findCards`.

## Main Views

- Lookup: search the CC-CEDICT dictionary.
- Import Words: import CSV/text vocabulary and filter known words.
- Import from Anki: select a deck, note type, vocabulary field, and example
  field; learned cards seed known vocabulary and suspended cards enter review.
- Review: inspect candidates, listen to examples, and create local cards.

See the repository-level [README](../README.md) and [HANDOFF](../HANDOFF.md)
for the complete project state and migration notes.
