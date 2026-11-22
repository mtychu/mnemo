# mnemo

mnemo helps turn vocabulary encountered through real-world language exposure
into useful study material, with less manual work between encountering a word
and preparing it for Anki.

Today, mnemo is a browser-based tool for preparing Chinese vocabulary from CSV
files and Anki. It looks words up in CC-CEDICT, supports reviewing unfamiliar
vocabulary, and saves local card drafts. Creating and syncing cards directly
with Anki is a future step; Japanese vocabulary and grammar are longer-term
directions.

## Current Workflow

### CSV import

1. Start the React app.
2. Use **Import** and select a CSV with one vocabulary item per row.
3. Optionally put context in the second column.
4. Words already in the browser's known-word store are filtered out.
5. Review unfamiliar words one at a time.
6. Look up definitions, inspect the example, and add a local card when needed.

### Anki import

The Anki page supports one deck and note type at a time:

- **Learned cards**: query `is:review -is:suspended`; import the configured
  vocabulary field plus validated words from the example field into the known
  vocabulary store.
- **Suspended cards**: query `is:suspended`; import only the configured
  vocabulary field into the mnemo review queue so fresh cards can be created.

The page loads only note types actually present in the selected deck. It also
shows a sample value for the selected vocabulary and example fields before the
import runs.

## Run Locally

### Frontend

```bash
cd frontend
npm install                 # first run only
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`.

Useful checks:

```bash
npm run build
npm run lint
```

The first browser visit loads `frontend/public/cedict.json` into IndexedDB.
The dictionary is cached locally after that.

For Chinese audio, put your Azure Speech resource key in the root `.env` file
after `AZURE_SPEECH_KEY=` and set `AZURE_SPEECH_REGION` to your resource's
region ID. The file is Git-ignored; do not share or commit your key. Start the
local speech service in another terminal from the project root:

```bash
python3 -m scripts.azure_tts_server
```

Restart the Vite server after updating its proxy configuration. The app's
Chinese listen buttons send text through the local service to Azure Speech,
randomly choosing `zh-TW-HsiaoChenNeural` (female) or `zh-TW-YunJheNeural`
(male). We exclude `zh-TW-HsiaoYuNeural` based on listening preference. These
requests count toward your Azure Speech quota and require internet access.
Audio is played in the app, not yet attached to Anki notes. Japanese playback
still uses browser speech. Example sentences and AI enrichment remain
placeholders.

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
  "http://localhost:5173"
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
- `cards`: local mnemo card drafts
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

- Local **Add card** creates an IndexedDB draft; it does not yet push to Anki.
- The current review flow marks a word known provisionally when a local card is
  added. The intended future behavior is to mark it known only after Anki
  reports that its card is learned.
- Example-derived Anki words have no individual Anki card IDs. They are known
  through provenance from a learned example, not through card synchronization.
- Enrichment and TTS implementations contain placeholders.
- IndexedDB is a local cache, not a shared account database.

## License

MIT
