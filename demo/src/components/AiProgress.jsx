/* Progress while the AI reads the attachments (user, 30-Nov-26: "it looks boring, add animation or percent").
   The AI does not report real progress, so the percent is an ESTIMATE from the time used and the number of files
   (about 8 s + 4 s per file). It slows down near the end, stops at 95 % until the answer comes, then the result shows. */
import { useEffect, useState } from 'react'
import { FileSearch, ScanLine, Sparkles, Upload } from 'lucide-react'

const STEPS = [
  { at: 0, icon: Upload, label: 'Sending files' },
  { at: 12, icon: ScanLine, label: 'Reading invoices' },
  { at: 70, icon: FileSearch, label: 'Checking amounts, dates and marks' },
]

export function useAiProgress(startedAt, files = 1, phase = 'read') {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!startedAt) return undefined
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [startedAt])
  if (!startedAt) return { pct: 0, step: 0, secs: 0 }
  const secs = Math.max(0, (now - startedAt) / 1000)
  const expected = 8 + 4 * Math.max(1, files)
  let pct = 95 * (1 - Math.exp(-secs / (expected / 2.2)))        // ~85 % at the expected time, never 100 before the answer
  if (phase === 'upload') pct = Math.min(pct, 11)                 // still sending the files
  else if (phase === 'done') pct = 100                            // the answer came: 100 % for a moment
  else pct = Math.max(pct, 12)
  pct = Math.round(pct)
  const step = phase === 'done' ? STEPS.length : STEPS.reduce((k, s, i) => (pct >= s.at ? i : k), 0)
  return { pct, step, secs: Math.floor(secs) }
}

// big version: section 6 / approver page
export default function AiProgress({ startedAt, files, phase }) {
  const { pct, step, secs } = useAiProgress(startedAt, files, phase)
  return (
    <div className="ai-prog" role="status" aria-live="polite">
      <div className="ai-prog-top">
        <span className="ai-prog-orb"><Sparkles size={18} /></span>
        <div className="ai-prog-text">
          <b>{step >= STEPS.length ? 'Done' : `${STEPS[step].label}…`}</b>
          <small className="muted">{files} file{files > 1 ? 's' : ''} · {secs}s</small>
        </div>
        <b className="ai-prog-pct mono">{pct}%</b>
      </div>
      <div className="ai-prog-bar"><span style={{ width: `${pct}%` }} /></div>
      <ol className="ai-prog-steps">
        {STEPS.map((s, i) => (
          <li key={s.label} className={i < step ? 'done' : i === step ? 'now' : ''}><s.icon size={13} />{s.label}</li>
        ))}
      </ol>
    </div>
  )
}

// small version: the status line under Attachments
export function AiProgressText({ startedAt, files, phase }) {
  const { pct } = useAiProgress(startedAt, files, phase)
  return <>AI is checking… <b className="mono">{pct}%</b></>
}
