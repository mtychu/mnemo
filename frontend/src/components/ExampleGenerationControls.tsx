import { Sparkles } from 'lucide-react'
import { Button, Slider } from '@mui/material'
import { ShortcutHint, type ShortcutId } from '../shortcuts'
import './ExampleGenerationControls.css'

export type ExampleDifficulty = 'beginner' | 'intermediate' | 'advanced'
export type ExampleCount = 2 | 3 | 4 | 5 | 6

interface ExampleGenerationControlsProps {
  difficulty: ExampleDifficulty
  count: ExampleCount
  loading: boolean
  disabled?: boolean
  hasExamples?: boolean
  shortcutId?: ShortcutId
  minCount?: number
  maxCount?: number
  countLabel?: string
  onDifficultyChange: (difficulty: ExampleDifficulty) => void
  onCountChange: (count: ExampleCount) => void
  onGenerate: () => void
}

const difficultyLabels: Record<ExampleDifficulty, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Native',
}

export function readExampleDifficulty(): ExampleDifficulty {
  const saved = typeof window !== 'undefined' && window.localStorage
    ? window.localStorage.getItem('mnemo-example-difficulty')
    : null
  return saved === 'beginner' || saved === 'intermediate' || saved === 'advanced' ? saved : 'advanced'
}

export function readExampleCount(): ExampleCount {
  const saved = typeof window !== 'undefined' && window.localStorage
    ? Number(window.localStorage.getItem('mnemo-example-count'))
    : 2
  return saved >= 2 && saved <= 6 ? saved as ExampleCount : 2
}

export function ExampleGenerationControls({
  difficulty,
  count,
  loading,
  disabled = false,
  hasExamples = false,
  shortcutId,
  minCount = 2,
  maxCount = 6,
  countLabel = 'Examples',
  onDifficultyChange,
  onCountChange,
  onGenerate,
}: ExampleGenerationControlsProps) {
  return (
    <div className="example-generation-controls">
      <div className="example-generation-control">
        <span>Difficulty: {difficultyLabels[difficulty]}</span>
        <Slider
          aria-label="Example difficulty"
          min={0}
          max={2}
          step={1}
          marks
          value={difficulty === 'beginner' ? 0 : difficulty === 'intermediate' ? 1 : 2}
          onChange={(_, value) => {
            const next = value === 0 ? 'beginner' : value === 1 ? 'intermediate' : 'advanced'
            window.localStorage.setItem('mnemo-example-difficulty', next)
            onDifficultyChange(next)
          }}
          valueLabelDisplay="off"
          disabled={loading || disabled}
        />
      </div>
      <div className="example-generation-control example-count-control">
        <span>{countLabel}: {count}</span>
        <Slider
          aria-label="Number of examples"
          min={minCount}
          max={maxCount}
          step={1}
          marks
          value={count}
          onChange={(_, value) => {
            const next = Number(value) as ExampleCount
            window.localStorage.setItem('mnemo-example-count', String(next))
            onCountChange(next)
          }}
          valueLabelDisplay="off"
          disabled={loading || disabled}
        />
      </div>
      <Button
        className="definition-ai-btn example-regenerate-btn"
        variant="outlined"
        size="small"
        startIcon={<Sparkles size={14} aria-hidden="true" />}
        disabled={loading || disabled}
        onClick={onGenerate}
      >
        {loading ? 'Generating…' : hasExamples ? 'Regenerate' : 'Generate'}
        {shortcutId && <ShortcutHint id={shortcutId} />}
      </Button>
    </div>
  )
}
