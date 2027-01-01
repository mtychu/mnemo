/**
 * IndexedDB wrapper for mnemo dictionary and known words.
 * 
 * Two tables (object stores):
 * 1. "entries" - CC-CEDICT dictionary (~125K rows)
 * 2. "knownWords" - Words user has marked as known
 * 
 * This module handles:
 * - Database initialization and schema
 * - One-time dictionary import from JSON
 * - Fast lookups by traditional or simplified characters
 * - Known words management
 */

import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { ExampleResponse } from '../api/enrichment';
import type { TargetLanguage } from '../languages';

// ============================================================
// TYPE DEFINITIONS
// ============================================================

/**
 * A single dictionary entry (matches our JSON format).
 * Short keys to save space in the 4MB JSON file.
 */
export interface DictEntry {
  t: string;      // traditional characters
  s: string;      // simplified characters  
  p: string;      // pinyin with tone numbers
  d: string[];    // definitions array
  pos?: string;
  senseId?: string;
  source?: string;
  definitionLanguage?: TargetLanguage | 'en';
  targetLanguage?: TargetLanguage;
}

interface MoeEntry {
  title?: unknown;
  heteronyms?: Array<{
    pinyin?: unknown;
    definitions?: Array<{ def?: unknown }>;
  }>;
}

export function parseMoeDictionary(data: unknown): DictEntry[] {
  if (!Array.isArray(data)) throw new Error('Expected an MOE dictionary JSON array.');
  const entries: DictEntry[] = [];
  for (const item of data as MoeEntry[]) {
    if (!item || typeof item.title !== 'string' || !Array.isArray(item.heteronyms)) continue;
    for (const heteronym of item.heteronyms) {
      if (!heteronym || !Array.isArray(heteronym.definitions)) continue;
      const definitions = heteronym.definitions
        .map(definition => definition?.def)
        .filter((definition): definition is string => typeof definition === 'string' && definition.trim().length > 0);
      if (!definitions.length) continue;
      entries.push({
        t: item.title,
        s: item.title,
        p: typeof heteronym.pinyin === 'string' ? heteronym.pinyin : '',
        d: definitions,
        source: 'MOE Revised Mandarin Chinese Dictionary',
        definitionLanguage: 'zh',
      });
    }
  }
  if (!entries.length) throw new Error('No MOE dictionary definitions were found in this file.');
  return entries;
}

const WIKTIONARY_POS_LABELS: Record<string, string> = {
  adj: '形容詞',
  adv: '副詞',
  noun: '名詞',
  verb: '動詞',
  classifier: '量詞',
  conj: '連接詞',
  det: '限定詞',
  intj: '感嘆詞',
  name: '專有名詞',
  num: '數詞',
  particle: '助詞',
  phrase: '詞組',
  postp: '後置詞',
  prep: '介系詞',
  pron: '代名詞',
  proverb: '諺語',
  suffix: '後綴',
  prefix: '前綴',
}

interface WiktionarySense {  t?: unknown;
  s?: unknown;
  p?: unknown;
  d?: unknown;
  pos?: unknown;
  senseId?: unknown;
  source?: unknown;
  definitionLanguage?: unknown;
}

export function parseWiktionaryDictionary(data: unknown): DictEntry[] {
  if (!Array.isArray(data)) throw new Error('Expected a Wiktionary sense JSON array.')
  const entries: DictEntry[] = []
  for (const item of data as WiktionarySense[]) {
    if (!item || typeof item.t !== 'string' || !Array.isArray(item.d)) continue
    const definitions = item.d.filter((definition): definition is string => typeof definition === 'string' && definition.trim().length > 0)
    if (!definitions.length) continue
    entries.push({
      t: item.t,
      s: typeof item.s === 'string' ? item.s : item.t,
      p: typeof item.p === 'string' ? item.p : '',
      d: definitions,
      pos: typeof item.pos === 'string' ? WIKTIONARY_POS_LABELS[item.pos] : undefined,
      senseId: typeof item.senseId === 'string' ? item.senseId : undefined,
      source: 'Wiktionary (Kaikki)',
      definitionLanguage: 'en',
    })
  }
  if (!entries.length) throw new Error('No Wiktionary senses were found in this file.')
  return entries
}

export async function importWiktionaryDictionary(db: IDBPDatabase<MnemoDBSchema>, data: unknown): Promise<number> {
  const entries = parseWiktionaryDictionary(data)
  const transaction = db.transaction(['entries', 'meta'], 'readwrite')
  const existing = await transaction.objectStore('meta').get('wiktionaryDictionaryImported')
  if (existing === 'true') {
    await transaction.done
    throw new Error('The Wiktionary dictionary has already been imported.')
  }
  for (const entry of entries) await transaction.objectStore('entries').add(entry)
  await transaction.objectStore('meta').put('true', 'wiktionaryDictionaryImported')
  await transaction.done
  return entries.length
}

export async function importMoeDictionary(db: IDBPDatabase<MnemoDBSchema>, data: unknown): Promise<number> {
  const entries = parseMoeDictionary(data);
  const transaction = db.transaction(['entries', 'meta'], 'readwrite');
  const existing = await transaction.objectStore('meta').get('moeDictionaryImported');
  if (existing === 'true') {
    await transaction.done;
    throw new Error('The MOE dictionary has already been imported.');
  }
  for (const entry of entries) await transaction.objectStore('entries').add(entry);
  await transaction.objectStore('meta').put('true', 'moeDictionaryImported');
  await transaction.done;
  return entries.length;
}

/**
 * A word the user has marked as "known".
 */
export interface KnownWord {
  storageKey: string;
  word: string;
  simplified: string;
  traditional: string;
  targetLanguage: TargetLanguage;
  addedDate: string;
  source: string;
}

/**
 * Database schema - tells TypeScript what tables and indexes exist.
 * This is a TypeScript-only construct; it enforces type safety.
 */
interface MnemoDBSchema extends DBSchema {
  entries: {
    key: number;              // Auto-incrementing ID
    value: DictEntry;         // The row data
    indexes: {
      'traditional': string;  // Index for lookup by traditional
      'simplified': string;   // Index for lookup by simplified
    };
  };
  knownWords: {
    key: string;
    value: Omit<KnownWord, 'storageKey' | 'targetLanguage'> & Partial<Pick<KnownWord, 'storageKey' | 'targetLanguage'>>;
    indexes: {
      'simplified': string;
      'traditional': string;
    };
  };
  knownWordsV2: {
    key: string;
    value: KnownWord;
    indexes: {
      'simplified': string;
      'traditional': string;
      'targetLanguage': TargetLanguage;
    };
  };
  cards: {
    key: number;
    value: {
      id?: number;
      word: string;
      traditional: string;
      simplified: string;
      pinyin: string;
      zhuyin?: string;
      partOfSpeech?: string;
      definitions: string[];
      sourceDefinitions?: string[];
      targetDefinitions?: string[];
      dictionarySources?: string[];
      senseKey?: string;
      senseId?: string;
      frequencyRank?: number;
      examples?: ExampleResponse[];
      nuance?: string;
      nuanceTranslations?: { en?: string; zh?: string };
      collocations?: string[];
      notes?: string;
      exampleSentence?: string;
      exampleTranslation?: string;
      exampleReading?: string;
      exampleZhuyin?: string;
      userNotes?: string;
      context?: string;
      language: 'zh' | 'ja';
      createdAt: string;
      lastReviewed?: string;
      reviewCount: number;
      syncState?: 'ready' | 'syncing' | 'synced' | 'failed';
      syncError?: string;
      updatedAt?: string;
      anki?: {
        deck: string;
        noteType: string;
        noteId: number;
        cardIds: number[];
        syncedAt: string;
      };
    };
    indexes: {
      'word': string;
      'createdAt': string;
    };
  };
  meta: {
    key: string;              // Metadata key (e.g., "dictVersion")
    value: string;            // Metadata value
  };
}

// ============================================================
// DATABASE INITIALIZATION
// ============================================================

const DB_NAME = 'mnemo';
const DB_VERSION = 7;  // Preserve data across future schema upgrades

/**
 * Open (or create) the database.
 * 
 * The upgrade callback runs when:
 * 1. Database doesn't exist yet (first visit)
 * 2. DB_VERSION is higher than what's stored (schema migration)
 */
export async function openMnemoDB(): Promise<IDBPDatabase<MnemoDBSchema>> {
  const database = await openDB<MnemoDBSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('entries')) {
        const entriesStore = db.createObjectStore('entries', {
          keyPath: undefined,
          autoIncrement: true,
        });
        entriesStore.createIndex('traditional', 't', { unique: false });
        entriesStore.createIndex('simplified', 's', { unique: false });
      }

      if (!db.objectStoreNames.contains('knownWords')) {
        const knownStore = db.createObjectStore('knownWords', { keyPath: 'word' });
        knownStore.createIndex('simplified', 'simplified', { unique: false });
        knownStore.createIndex('traditional', 'traditional', { unique: false });
      }

      if (!db.objectStoreNames.contains('knownWordsV2')) {
        const knownStore = db.createObjectStore('knownWordsV2', { keyPath: 'storageKey' });
        knownStore.createIndex('simplified', 'simplified', { unique: false });
        knownStore.createIndex('traditional', 'traditional', { unique: false });
        knownStore.createIndex('targetLanguage', 'targetLanguage', { unique: false });
      }

      if (!db.objectStoreNames.contains('cards')) {
        const cardsStore = db.createObjectStore('cards', {
          keyPath: 'id',
          autoIncrement: true,
        });
        cardsStore.createIndex('word', 'word', { unique: false });
        cardsStore.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta');
      }
    },
  })
  if (await database.get('meta', 'knownWordsLanguageMigration') !== 'true') {
    const legacy = await database.getAll('knownWords')
    const transaction = database.transaction('knownWordsV2', 'readwrite')
    for (const entry of legacy) {
      const targetLanguage = entry.targetLanguage ?? 'zh'
      await transaction.store.put({
        ...entry,
        storageKey: knownWordStorageKey(targetLanguage, entry.word),
        targetLanguage,
      })
    }
    await transaction.done
    await database.put('meta', 'true', 'knownWordsLanguageMigration')
  }
  return database
}

function knownWordStorageKey(targetLanguage: TargetLanguage, word: string): string {
  return `${targetLanguage}:${word}`
}

// ============================================================
// DICTIONARY OPERATIONS
// ============================================================

/**
 * Check if dictionary has been loaded.
 */
const DICTIONARY_SOURCE_VERSIONS: Record<TargetLanguage, string> = {
  zh: 'cedict-2026-12-26-124830',
  ja: 'jmdict-2026-12-31',
}

export async function isDictLoaded(db: IDBPDatabase<MnemoDBSchema>, language: TargetLanguage): Promise<boolean> {
  const [loaded, version] = await Promise.all([
    db.get('meta', `dictLoaded:${language}`),
    db.get('meta', `dictSourceVersion:${language}`),
  ])
  if (language === 'zh' && loaded !== 'true') {
    const legacyLoaded = await db.get('meta', 'dictLoaded')
    const legacyVersion = await db.get('meta', 'dictSourceVersion')
    return legacyLoaded === 'true' && legacyVersion === DICTIONARY_SOURCE_VERSIONS.zh
  }
  return loaded === 'true' && version === DICTIONARY_SOURCE_VERSIONS[language]
}

/**
 * Load dictionary from JSON into IndexedDB.
 * 
 * This is called once on first visit. Progress callback allows
 * showing a loading bar since it takes a few seconds.
 * 
 * @param db - The database instance
 * @param jsonUrl - URL to fetch the dictionary JSON
 * @param onProgress - Callback with (loaded, total) for progress bar
 */
export async function loadDictionary(
  db: IDBPDatabase<MnemoDBSchema>,
  jsonUrl: string,
  language: TargetLanguage,
  onProgress?: (loaded: number, total: number) => void
): Promise<void> {
  console.log('Fetching dictionary JSON...');
  
  // Fetch the JSON file
  const response = await fetch(jsonUrl);
  let payload: unknown
  if (jsonUrl.endsWith('.gz') || jsonUrl.endsWith('.gzip')) {
    if (!response.body || typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open the compressed Japanese dictionary.')
    payload = JSON.parse(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text())
  } else {
    payload = await response.json()
  }
  const entries = (payload as DictEntry[]).map(entry => ({
    ...entry,
    targetLanguage: language,
    definitionLanguage: language === 'ja' ? 'en' : entry.definitionLanguage,
    source: language === 'ja' ? 'JMdict (EDRDG)' : entry.source,
  }));
  
  console.log(`Loaded ${entries.length} ${language} entries, inserting into IndexedDB...`);
  
  // Insert in batches to avoid blocking the UI
  const BATCH_SIZE = 5000;
  const total = entries.length;
  
  if (language === 'zh') {
    const cleanup = db.transaction('entries', 'readwrite')
    let cursor = await cleanup.store.openCursor()
    while (cursor) {
      if (!cursor.value.targetLanguage || cursor.value.targetLanguage === 'zh') await cursor.delete()
      cursor = await cursor.continue()
    }
    await cleanup.done
  } else {
    const cleanup = db.transaction('entries', 'readwrite')
    let cursor = await cleanup.store.openCursor()
    while (cursor) {
      if (cursor.value.targetLanguage === language) await cursor.delete()
      cursor = await cursor.continue()
    }
    await cleanup.done
  }

  for (let i = 0; i < total; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    
    // Use a transaction for each batch
    const tx = db.transaction('entries', 'readwrite');
    await Promise.all([
      ...batch.map(entry => tx.store.add(entry)),
      tx.done,
    ]);
    
    // Report progress
    const loaded = Math.min(i + BATCH_SIZE, total);
    onProgress?.(loaded, total);
    
    // Yield to UI thread briefly
    await new Promise(r => setTimeout(r, 0));
  }
  
  // Mark the exact bundled source as loaded per language.
  await db.put('meta', 'true', `dictLoaded:${language}`);
  await db.put('meta', DICTIONARY_SOURCE_VERSIONS[language], `dictSourceVersion:${language}`);
  await db.put('meta', String(total), `dictEntryCount:${language}`);
  console.log('Dictionary loaded into IndexedDB');
}

/**
 * Search the dictionary.
 * 
 * Returns words that START WITH the query. Exact matches appear first.
 * 
 * Examples:
 *   search("便")   → 便, 便宜, 便利, 便當, ...
 *   search("便宜") → 便宜, 便宜行事, ...
 * 
 * @param db - The database instance
 * @param query - Chinese characters to search for
 * @param limit - Maximum results to return (default 20)
 * @returns Array of matching entries, exact matches first
 */
export async function search(
  db: IDBPDatabase<MnemoDBSchema>,
  query: string,
  limit: number = 20,
  language: TargetLanguage = 'zh',
): Promise<DictEntry[]> {
  if (!query) return [];
  
  // IDBKeyRange.bound creates a range query:
  // - Start: "便" (inclusive)
  // - End: "便\uffff" (inclusive) - \uffff is highest Unicode char
  // This matches: 便, 便宜, 便利, etc. (anything starting with query)
  const range = IDBKeyRange.bound(query, query + '\uffff');
  
  const results: DictEntry[] = [];
  const seen = new Set<string>();
  
  // Helper to add entry if not duplicate
  const addIfNew = (entry: DictEntry): boolean => {
    const key = JSON.stringify([entry.t, entry.s, entry.p, entry.d]);
    if (seen.has(key)) return false;
    seen.add(key);
    results.push(entry);
    return true;
  };
  
  // Search traditional index first
  const tx = db.transaction('entries', 'readonly');
  const tradIndex = tx.store.index('traditional');
  
  let cursor = await tradIndex.openCursor(range);
  while (cursor && results.length < limit) {
    const entry = cursor.value as DictEntry
    if ((entry.targetLanguage ?? 'zh') === language) addIfNew(entry)
    cursor = await cursor.continue();
  }
  
  // If we didn't hit limit, also search simplified
  if (results.length < limit) {
    const simpIndex = tx.store.index('simplified');
    let simpCursor = await simpIndex.openCursor(range);
    
    while (simpCursor && results.length < limit) {
      const entry = simpCursor.value as DictEntry
      if ((entry.targetLanguage ?? 'zh') === language) addIfNew(entry)
      simpCursor = await simpCursor.continue();
    }
  }
  
  // Sort: exact matches first, then by length (shorter = more common)
  results.sort((a, b) => {
    const aExact = a.t === query || a.s === query;
    const bExact = b.t === query || b.s === query;
    
    // Exact matches first
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;
    
    // Then by length (shorter words first)
    return a.t.length - b.t.length;
  });
  
  return results;
}

/**
 * Check whether a candidate is an exact CC-CEDICT entry rather than merely a
 * prefix of another word.
 */
export async function countDictionaryEntries(
  db: IDBPDatabase<MnemoDBSchema>,
  language: TargetLanguage,
): Promise<number> {
  const transaction = db.transaction('entries', 'readonly')
  let count = 0
  let cursor = await transaction.store.openCursor()
  while (cursor) {
    if ((cursor.value.targetLanguage ?? 'zh') === language) count += 1
    cursor = await cursor.continue()
  }
  return count
}

export async function isDictionaryWord(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  language: TargetLanguage = 'zh',
): Promise<boolean> {
  return (await lookupExact(db, word, language)).length > 0;
}

export async function lookupExact(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  language: TargetLanguage = 'zh',
): Promise<DictEntry[]> {
  if (!word) return [];
  const transaction = db.transaction('entries', 'readonly');
  const [traditional, simplified] = await Promise.all([
    transaction.store.index('traditional').getAll(word),
    transaction.store.index('simplified').getAll(word),
  ]);
  const seen = new Set<string>();
  return [...traditional, ...simplified].filter(entry => {
    if ((entry.targetLanguage ?? 'zh') !== language) return false
    const key = JSON.stringify([entry.t, entry.s, entry.p, entry.d]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function lookupWithVariants(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  language: TargetLanguage = 'zh',
): Promise<DictEntry[]> {
  const exact = await lookupExact(db, word, language);
  if (exact.length || !word || language !== 'zh') return exact;
  const OpenCC = await import('opencc-js/t2cn');
  const simplified = OpenCC.Converter({ from: 'tw', to: 'cn' })(word);
  return simplified === word ? [] : lookupExact(db, simplified, language);
}

// ============================================================
// KNOWN WORDS OPERATIONS
// ============================================================

/**
 * Mark a word as known.
 */
export async function addKnownWord(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  simplified: string,
  traditional: string,
  source = 'mnemo',
  targetLanguage: TargetLanguage = 'zh',
): Promise<void> {
  const entry: KnownWord = {
    storageKey: knownWordStorageKey(targetLanguage, word),
    word,
    simplified,
    traditional,
    targetLanguage,
    addedDate: new Date().toISOString(),
    source,
  };
  await db.put('knownWordsV2', entry);
}

/**
 * Import known words from an external source such as Anki.
 * Existing words are preserved and not counted as new imports.
 */
export async function importKnownWords(
  db: IDBPDatabase<MnemoDBSchema>,
  words: Array<Pick<KnownWord, 'word' | 'simplified' | 'traditional' | 'source'>>,
  targetLanguage: TargetLanguage = 'zh',
): Promise<number> {
  const existing = new Set(await db.getAllKeys('knownWordsV2'));
  const transaction = db.transaction('knownWordsV2', 'readwrite');
  let added = 0;

  for (const word of words) {
    const storageKey = knownWordStorageKey(targetLanguage, word.word)
    if (!word.word || existing.has(storageKey)) continue;

    await transaction.store.add({
      ...word,
      storageKey,
      targetLanguage,
      addedDate: new Date().toISOString(),
    });
    existing.add(storageKey);
    added += 1;
  }

  await transaction.done;
  return added;
}

/**
 * Check if a word is known.
 */
export async function isWordKnown(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  targetLanguage: TargetLanguage = 'zh',
): Promise<boolean> {
  const entry = await db.get('knownWordsV2', knownWordStorageKey(targetLanguage, word));
  return entry !== undefined;
}

export async function getKnownWordEntry(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  targetLanguage: TargetLanguage = 'zh',
): Promise<KnownWord | undefined> {
  const exact = await db.get('knownWordsV2', knownWordStorageKey(targetLanguage, word))
  if (exact) return exact
  const transaction = db.transaction('knownWordsV2', 'readonly')
  const [traditional, simplified] = await Promise.all([
    transaction.store.index('traditional').get(word),
    transaction.store.index('simplified').get(word),
  ])
  const fallback = traditional ?? simplified
  return fallback?.targetLanguage === targetLanguage ? fallback : undefined
}

export async function removeKnownWord(
  db: IDBPDatabase<MnemoDBSchema>,
  word: string,
  targetLanguage: TargetLanguage = 'zh',
): Promise<KnownWord | undefined> {
  const existing = await getKnownWordEntry(db, word, targetLanguage)
  if (existing) await db.delete('knownWordsV2', existing.storageKey)
  return existing
}

/**
 * Remove words already present in the persistent vocabulary store.
 *
 * The generic item type lets callers retain extra fields such as CSV context.
 */
export async function filterKnownWords<T extends { word: string }>(
  db: IDBPDatabase<MnemoDBSchema>,
  items: T[],
  targetLanguage: TargetLanguage = 'zh',
): Promise<T[]> {
  const knownWords = new Set(await db.getAllKeys('knownWordsV2'));
  return items.filter(item => !knownWords.has(knownWordStorageKey(targetLanguage, item.word)));
}

/**
 * Get count of known words.
 */
export async function getKnownWordCount(
  db: IDBPDatabase<MnemoDBSchema>,
  targetLanguage: TargetLanguage = 'zh',
): Promise<number> {
  return db.countFromIndex('knownWordsV2', 'targetLanguage', targetLanguage);
}

/**
 * Get all known words (for export/backup).
 */
export async function getAllKnownWords(
  db: IDBPDatabase<MnemoDBSchema>,
  targetLanguage: TargetLanguage = 'zh',
): Promise<KnownWord[]> {
  return db.getAllFromIndex('knownWordsV2', 'targetLanguage', targetLanguage);
}
