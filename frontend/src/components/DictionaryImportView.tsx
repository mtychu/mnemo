import { useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Languages } from 'lucide-react'
import { Button, IconButton } from '@mui/material'
import './ImportView.css'

interface DictionaryImportViewProps {
  onImportDictionary: (file: File) => Promise<number>
  onImportWiktionaryDictionary: (file: File) => Promise<number>
  onBack: () => void
}

export function DictionaryImportView({ onImportDictionary, onImportWiktionaryDictionary, onBack }: DictionaryImportViewProps) {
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
        <h1>Import Dictionaries</h1>
      </header>

      <div className="import-content">
        <p className="instructions">Add optional monolingual, grammatical, or POS dictionary data to the local lookup database.</p>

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
        <div className="import-source-actions" aria-label="Dictionary sources">
          <Button variant="outlined" onClick={() => dictionaryInputRef.current?.click()} disabled={importing} startIcon={<BookOpen size={16} aria-hidden="true" />}>
            Import MOE dictionary
          </Button>
          <Button variant="outlined" onClick={() => wiktionaryInputRef.current?.click()} disabled={importing} startIcon={<Languages size={16} aria-hidden="true" />}>
            Import Wiktionary senses
          </Button>
        </div>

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
