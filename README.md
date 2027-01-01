# mnemo

mnemo helps turn vocabulary encountered through real-world language exposure
into useful study material, with less manual work between encountering a word
and preparing it for Anki.

Today, mnemo is a browser-based tool for preparing Chinese and Japanese
vocabulary from single lookups, CSV files, and Anki. It uses CC-CEDICT for
Chinese and JMdict for Japanese, supports reviewing unfamiliar vocabulary, and
keeps editable local drafts separate from Anki synchronization.

## Current Workflow

### CSV import

1. Start the React app.
2. Use **Import** and select a CSV with one vocabulary item per row.
3. Optionally put context in the second column.
4. Words already in the browser's known-word store are filtered out. Each CSV
  row remains one queue item; mnemo does not split imported vocabulary or
  expressions automatically.
5. Review unfamiliar words one at a time. For a multi-character file-imported
  row, **Show component words** offers dictionary-valid pieces as an optional
  selection. Only chosen pieces are appended to the queue; the original entry
  remains intact.
6. Look up the word and select all matching meanings. Chinese definitions are
  shown first when available; expand `EN` for English definitions when needed.
  English-only dictionary results are shown directly. The first example is
  selected by default, and usage notes remain optional. **Save card & next**
  stores a ready local draft and continues the review without requiring Anki.
  It also adds dictionary-valid vocabulary from the selected example sentence
  to `knownWords`, excluding the target word and common function words.

Single dictionary lookups use the same local-draft creation path from their
detail view. The home page keeps three independent entry points: **Import
words**, **Resume review queue**, and the **N cards ready to sync** preview.
The preview lets you inspect every pending draft and choose the destination
deck. The adjacent sync icon immediately sends all ready drafts to that deck;
it does not open another screen. Sync creates or updates `glyph-zh` notes,
stores their note/card IDs, and leaves failed cards available for retry.

The undo button reverses review actions within the current session, including
known-word changes and saved drafts. Cached audio and generated content remain
available; undo history is cleared when leaving the review.

The review queue, including words added from the dictionary side panel, is saved
in IndexedDB. Refreshing the page resumes the queue at its previous position.
Using **Exit** preserves the queue; completing the queue and returning clears it
so a later import can start fresh. Refreshing or reopening the app leaves the
queue available through **Resume review queue** on the home page instead of
opening review automatically.

### Anki vocabulary builder

The home page now separates **Import words** from **Import dictionaries**.

Under **Import words**, **Build known vocabulary from Anki** runs in two phases:

1. Choose all or selected decks, a card state, a note type, one card type, the
  vocabulary field, and one or more sentence fields.
2. Preview separate lists for vocabulary-field words and dictionary-validated
  sentence words, select the desired entries, then add them to `knownWords`.

For Chinese, the default scope selects all decks and prefers the
`Chinese Sentence` note type, `Word` field, and all three `Example Sentence`
fields. Sentence-derived words are only included when they exist in the local
Chinese dictionary.

### Chinese Sentence to glyph-zh migration

The migration script changes existing `Chinese Sentence` notes to `glyph-zh` in
place, rather than creating replacement notes. This preserves the card IDs and
Anki scheduling history. It always records a dry-run report before a full apply
is attempted, and apply mode verifies card ID, interval, due date, repetitions,
lapses, ease factor, queue, type, and learning state after each conversion.

```bash
python3 scripts/migrate_chinese_sentence_to_glyph.py
python3 scripts/migrate_chinese_sentence_to_glyph.py --apply
```

Run the command from the project root while Anki and the local Python service are
running. The default command is a non-destructive dry run. Apply mode:

- uses the existing `Chinese Sentence` vocabulary, pronunciation, and definitions
  where present, then fills gaps from CC-CEDICT, MOE, and Wiktionary;
- uses AI for missing definitions/POS and always regenerates the new examples;
- keeps an existing Example 1 as Example 2 when it is shorter than 20 characters;
- regenerates both examples when the existing sentence is 20 characters or longer;
- leaves migrated notes eligible for a separate English nuance backfill in `note_short` and carries the old Notes field into `note_full`;
- regenerates vocabulary and first-example MP3 audio for every migrated note;
- adds `mnemo-migrated-chinese-sentence` to preserved tags;
- aborts and rolls the individual note back if its review schedule changes.

The report is written to `data/chinese-sentence-to-glyph-report.json` by default.
It is updated after every note, and rerunning apply resumes because successfully
converted notes no longer match the source note type. Use `--limit N` to migrate a
small measured batch first. `--workers N` controls concurrent AI/TTS preparation;
Anki conversion itself remains serial so card-history verification is deterministic.

### Anki review import

The separate suspended-card Anki page supports one deck and note type at a time:

- **Learned cards**: query `is:review -is:suspended`; import the configured
  vocabulary field plus validated words from the example field into the known
  vocabulary store.
- **Suspended cards**: query `is:suspended`; import only the configured
  vocabulary field into the mnemo review queue so fresh cards can be created.

The page loads only note types actually present in the selected deck. It also
shows a sample value for the selected vocabulary and example fields before the
import runs.

## Run Locally

### Frontend and local service

Mnemo needs two local processes for the full workflow. The React frontend can load without the backend, but audio playback, AI enrichment, and Anki sync audio require the Python service on `127.0.0.1:8766`.

Terminal 1, from the project root:

```bash
python3 -m scripts.azure_tts_server
```

Terminal 2:

```bash
cd frontend
npm install                 # first run only
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`. The service starts with the repository `.env`; `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` are required for audio, and `AZURE_LUNA_KEY` is required for AI enrichment.

Useful checks:

```bash
npm run build
npm run lint
```

Frontend tests and the Python service tests can be run from the repository root:

```bash
cd frontend
node --test --test-reporter=spec tests/*.test.mjs
cd ..
python3 -m unittest discover -s tests
```

The first visit to each study language loads its dictionary into IndexedDB.
Chinese uses `frontend/public/cedict.json`; Japanese uses the compressed
`frontend/public/jmdict.json.gzip` index. Both are cached locally.

The Japanese index is derived from EDRDG's JMdict English edition and is
licensed CC BY-SA 4.0. Keep JMdict/EDRDG attribution with redistributed data.
Refresh the compact bundled index with:

```bash
python3 scripts/download_jmdict.py
```

Japanese drafts retain up to six selected examples locally. Reading drafts sync
to the 38-field `glyph-ja` model with six sentence, kana-reading, audio, and
translation slots.
Output drafts sync to lean Output models with a maximum of three responses:
`glyph-zh-output` uses 23 fields and `glyph-ja-output` uses 20 fields. Reading
models retain six-example capacity; Output models contain only prompt,
context/notes, and the used response, reading, audio, translation, and nuance
slots.

Optional Wiktionary POS and sense metadata can be prepared from Kaikki's
Chinese JSONL stream, reduced to CC-CEDICT-overlapping words by default, and
imported from the Import page:

```bash
python3 scripts/download_wiktionary_chinese.py
```

This writes the Git-ignored `data/wiktionary-chinese.json`. Select **Import
Wiktionary senses** in mnemo to add it. CC-CEDICT remains the primary meaning
source. A confidently matching Wiktionary sense contributes its POS metadata to
the CC-CEDICT row; users select the meaning once. Unmatched Wiktionary senses are
hidden when CC-CEDICT covers the word, and appear as choices only when the
primary dictionaries contain no entry. Ambiguous matches stay untagged and use
the existing AI POS fallback.

The Wiktionary-derived index is based on English Wiktionary contributors, via
Kaikki/Wiktextract, and is licensed CC BY-SA 3.0. Keep this attribution with any
redistributed generated index.

Chinese `glyph-zh` notes use the 2026 Shiberu Traditional Chinese (Taiwan) Word
Frequency List for the `index` field. Words outside the top 60,000 receive
`N/A`. The list is CC BY-SA 4.0; its README, licence, and attribution are stored
beside `frontend/public/zh-hant-frequency.tsv`. Refresh the data with:

```bash
python3 scripts/download_zh_frequency.py
```

For Chinese-language definitions, download the Ministry of Education's Revised
Mandarin Chinese Dictionary from the project root:

```bash
python3 -m scripts.download_moe_dictionary
```

In **Import**, choose **Import MOE dictionary** and select
`data/moe-dictionary.json`. This adds entries without replacing existing cards,
known words, or CC-CEDICT. The dictionary file is large and Git-ignored. Its
text is published by Taiwan's Ministry of Education under
[CC BY-ND 3.0 Taiwan](https://creativecommons.org/licenses/by-nd/3.0/tw/);
the machine-readable source is [g0v/moedict-data](https://github.com/g0v/moedict-data).
The original definition text is retained. Browser data is local to each origin.

For Chinese and Japanese audio, put your Azure Speech resource key in the root `.env` file
after `AZURE_SPEECH_KEY=` and set `AZURE_SPEECH_REGION` to your resource's
region ID. The file is Git-ignored; do not share or commit your key. Start the
local speech service in another terminal from the project root:

```bash
python3 -m scripts.azure_tts_server
```

Restart the Vite server after updating its proxy configuration. The app's
Listen buttons send text through the local service to Azure Speech. Chinese
randomly uses `zh-TW-HsiaoChenNeural` or `zh-TW-YunJheNeural`; Japanese randomly
uses `ja-JP-NanamiNeural` or `ja-JP-KeitaNeural`. These
requests count toward your Azure Speech quota and require internet access.
The app caches audio for each exact text in browser Cache Storage, so replaying
it uses the same recording and voice without another request. There is no
automatic clip-count limit; storage usage grows with the requested audio.
Browser storage may be cleared or evicted, and is specific to the browser
profile and origin. It is not a permanent backup. If storage is unavailable,
audio is cached in memory only for the current session.
Audio is played in the app and, during synchronization, generated MP3 audio is
stored in Anki and attached to the selected Glyph note type's supported audio
fields.

For on-demand AI card enrichment in the selected study language, add
`AZURE_LUNA_KEY` to the root `.env` file. The default Responses endpoint is
`https://mnemo-ai.services.ai.azure.com/openai/v1/responses`, using model
`gpt-6-luna`. Override these with `AZURE_LUNA_ENDPOINT` or
`AZURE_LUNA_DEPLOYMENT` if your Azure resource uses a different endpoint or
deployment name. Restart the local Python service after changing `.env`.
Dictionary lookup uses local sources first. If no entry is found, the service
requests definitions in the selected target language from Azure. Choosing **I don't know this**
plays the word and automatically requests examples in Chinese or Japanese;
the word, available dictionary definitions, and imported context are sent to
Azure. Nuance controls use the selected native/source and target languages;
results are stored in IndexedDB by language-qualified request and reused on later visits in the same
browser profile and origin. Pinyin and Zhuyin are generated locally, using
dictionary readings for the vocabulary and its occurrences in examples when
available. Multiple dictionary readings are displayed as possibilities; before
saving, selected meanings must agree on one pronunciation. Other automatically
inferred sentence readings may still need review for ambiguous characters.
The Azure key stays in the local service and is never
sent to the browser. Model requests may incur charges. Japanese and WordDetail
enrichment are not connected to this service yet.

Each example card reveals its reading first; expand `EN` within that reading
to request an English translation. English definitions use local dictionary
entries when available. A separate Azure request is available only if no
dictionary definitions were found at all.

### Python tools

```bash
cd /path/to/mnemo
uv sync
uv run python scripts/download_cedict.py       # one-time dictionary download
uv run python -m mnemo.dictionary.database      # optional SQLite cache setup
uv run python -m mnemo.importer                 # backend importer smoke test
```

### Azure Speech sample

To try a Taiwan Mandarin voice, create an Azure Speech resource and find its
key and region under **Keys and Endpoint** in the Azure portal. Speech requests
may incur charges depending on your resource and usage. In a terminal, set the
region to your resource's region ID (for example, `eastus`) and enter the key
without echoing it or putting it in your shell history:

```bash
export AZURE_SPEECH_REGION=eastus
read -rs AZURE_SPEECH_KEY
export AZURE_SPEECH_KEY
python3 scripts/azure_tts_sample.py
```

By default, the script requests both preferred voices using the same text and
writes two WAV files under `/tmp` on Linux. Each filename contains the voice name.
It checks for existing files before making requests and will not overwrite
them; use `--output` to choose a different base path. Two voices mean two
requests count toward your Azure Speech quota. If a request fails partway
through, earlier files remain; choose a different base path for a fresh run.

To try a particular voice or different text:

```bash
python3 scripts/azure_tts_sample.py --voice zh-TW-YunJheNeural \
  --text '這家咖啡店很便宜。' --output /tmp/mnemo-yunjhe.wav
```

To choose one random voice, use `--voice random`. It chooses male or female
with equal probability. To choose a voice explicitly, use `--voice` with
`zh-TW-YunJheNeural` (male) or `zh-TW-HsiaoChenNeural` (female). This script
reads environment variables rather than `.env`; remove the key from your shell
afterward with `unset AZURE_SPEECH_KEY`.

## AnkiConnect Setup

Anki must be open with AnkiConnect enabled. On macOS, edit:

```text
~/Library/Application Support/Anki2/addons21/2055492159/config.json
```

The Vite origin must be allowed. For the usual port:

```json
"webCorsOriginList": [
  "http://localhost",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174"
]
```

Restart Anki after changing the configuration. A quick connectivity check is:

```bash
python3 -c 'import json,urllib.request; p=json.dumps({"action":"version","version":6}).encode(); r=urllib.request.Request("http://localhost:8765",data=p,headers={"Content-Type":"application/json"}); print(urllib.request.urlopen(r).read().decode())'
```

## Data And Backups

The frontend stores the following data in browser IndexedDB:

- `entries`: CC-CEDICT dictionary rows
- `knownWords`: vocabulary considered known by the current workflow
- `cards`: local mnemo drafts, sync state/errors, and Anki note/card IDs and timestamps
- `meta`: dictionary loading metadata

IndexedDB is local to a browser profile and origin. It does not automatically
move to another browser, computer, or port. Use the Import page's **Import
backup** action for a JSON backup produced by the Anki export tool, and keep
the Anki collection itself backed up separately.

## Anki Utilities

Inspect available decks and note types:

```bash
uv run python scripts/export_anki_known_words.py --list-options
```

Export learned Anki vocabulary to JSON:

```bash
uv run python scripts/export_anki_known_words.py \
  --deck "中文" \
  --note-type "Chinese Sentence" \
  --vocab-field "Word" \
  --sentence-field "Example Sentence 1"
```

The export includes the configured vocabulary and tokenized example words.
The browser UI is the preferred import path because it previews candidates
and validates sentence-derived words against CC-CEDICT.

The existing `Glyph` model was cloned non-destructively into:

- `glyph-ja`
- `glyph-zh`

The original `Glyph` model and notes remain untouched until migration is
explicitly tested. Re-run the split utility only if setting up a new Anki
collection:

```bash
uv run python scripts/split_glyph_note_type.py
```

Rotate example sentences on notes reviewed since the last run. Use `--sync` to
sync before (to count reviews from other devices) and after, and `--dry-run` to
preview. The first run only records a baseline.

```bash
uv run python scripts/rotate_glyph_examples.py --sync
```

## Project Structure

```text
mnemo/
├── frontend/
│   └── src/
│       ├── api/                 # AnkiConnect and enrichment clients
│       ├── components/          # Import, Anki import, review, detail views
│       └── db/                  # IndexedDB dictionary and card storage
├── scripts/
│   ├── download_cedict.py
│   ├── export_dict_json.py
│   ├── export_anki_known_words.py
│   ├── rotate_glyph_examples.py
│   └── split_glyph_note_type.py
├── src/mnemo/                   # Original Python dictionary/import layer
├── data/                        # Runtime data; large files may be ignored
├── examples/                    # Sample CSV/text inputs
├── HANDOFF.md                   # Detailed continuation notes
└── ROADMAP.md                   # Longer-term plan
```

## Important Current Limitations

- Review and single lookup save local drafts without contacting Anki.
- The card count opens a preview of all ready drafts and lets you choose the
  destination deck. The adjacent homepage icon syncs all ready `glyph-zh`
  drafts immediately through a running AnkiConnect.
- Failed syncs retain their local draft and error message for retry.
- Saving or syncing a card draft does not mark the word known. Synchronizing
  known status from learned Anki cards is a future step.
- Example-derived Anki words have no individual Anki card IDs. They are known
  through provenance from a learned example, not through card synchronization.
- A synced card is tied to its selected destination deck. Choosing another deck
  later creates or reuses a note in that deck and replaces the stored sync
  destination; it does not move the old note automatically.
- IndexedDB is a local cache, not a shared account database.

## License

MIT
