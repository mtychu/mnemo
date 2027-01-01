import { useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Languages } from 'lucide-react'
import { Button, IconButton } from '@mui/material'
import type { TargetLanguage } from '../languages'
import { targetLanguages } from '../languages'
import './ImportView.css'

interface DictionaryImportViewProps {
  targetLanguage: TargetLanguage
  onImportDictionary: (file: File) => Promise<number>
  onImportWiktionaryDictionary: (file: File) => Promise<number>
  onBack: () => void
}

export function DictionaryImportView({ targetLanguage, onImportDictionary, onImportWiktionaryDictionary, onBack }: DictionaryImportViewProps) {
  const dictionaryInputRef = useRef<HTMLInputElement>(null)
  const wiktionaryInputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')
  const [importing, setImporting] = useState(false)

  const importFile = async (file: File, kind: 'moe' | 'wiktionary') => {
    setImporting(true)
    setStatus(kind === 'moe' ? 'Importing MOE dictionary…' : 'Importing Wiktionary senses…')
    try {
      const count = await (kind === 'moe' ? onImportDictionary(file) : onImportWiktionaryDictionary(file))
      setStatus(`Imported ${count.toLocaleString()} ${kind === 'moe' ? 'dictionary entries' : 'Wiktionary senses'}.`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Dictionary import failed.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="import-view">
      <header>
        <IconButton className="back-btn icon-back-btn" onClick={onBack} aria-label="Back" title="Back">
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
        <h1>{targetLanguages[targetLanguage].name} dictionaries</h1>
      </header>

      <div className="import-content">
        <p className="instructions">{targetLanguage === 'zh'
          ? 'Add optional monolingual, grammatical, or POS dictionary data to the Chinese lookup database.'
          : 'Japanese uses the bundled JMdict dictionary. No optional Japanese dictionary import is available yet.'}</p>

        <input
          ref={dictionaryInputRef}
          type="file"
          accept=".json,application/json"
          onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) await importFile(file, 'moe')
          }}
          style={{ display: 'none' }}
        />
        {targetLanguage === 'zh' && (
          <div className="import-source-actions" aria-label="Chinese dictionary sources">
            <Button variant="outlined" onClick={() => dictionaryInputRef.current?.click()} disabled={importing} startIcon={<BookOpen size={16} aria-hidden="true" />}>
              Import MOE dictionary
            </Button>
            <Button variant="outlined" onClick={() => wiktionaryInputRef.current?.click()} disabled={importing} startIcon={<Languages size={16} aria-hidden="true" />}>
              Import Wiktionary senses
            </Button>
          </div>
        )}

        <input
          ref={wiktionaryInputRef}
          type="file"
          accept=".json,application/json"
          onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) await importFile(file, 'wiktionary')
          }}
          style={{ display: 'none' }}
        />
        {status && <p role="status">{status}</p>}
      </div>
    </div>
  )
}
