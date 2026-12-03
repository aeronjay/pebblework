// A stage's deadline ("finish by"), shown and set the same way everywhere: the board card, its drawer, the plan
// picker and Home.
import { Flag } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import type { Card } from '../../../db/types'
import { FINISH_TONE, finishBy } from '../../projects/model'
import { useToast } from '../../quests/components/toastContext'
import { DatePopover } from '../../tasks/DatePopover'
import { updateCard } from '../repo'

const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

// Read-only: "Fri · 3 days left". Nothing once the stage is done or has no deadline.
export function FinishByBadge({ deadline, todayKey, done = false, className = '' }: { deadline?: string; todayKey: string; done?: boolean; className?: string }) {
  const f = finishBy(deadline, todayKey, done)
  if (!f) return null
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[7px] px-1.5 text-[11.5px] font-medium whitespace-nowrap tabular-nums ${FINISH_TONE[f.tone]} ${className}`}
      aria-label={`${f.label}, ${f.left.toLowerCase()}`}
      title={f.label}
    >
      <Flag aria-hidden className="size-3" strokeWidth={2} />
      {f.days === 0 ? 'Finish today' : f.left}
    </span>
  )
}

// Set or change it: a chip with the time left, or (none yet) a quiet "Deadline" button. Opens the month grid.
export function FinishByControl({ card, todayKey, done = false }: { card: Card; todayKey: string; done?: boolean }) {
  const toast = useToast()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const f = finishBy(card.deadline, todayKey, done)
  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }, [])
  if (done) return null
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={f ? `Deadline for ${card.title}: ${f.label}, ${f.left.toLowerCase()}. Change` : `Set a deadline for ${card.title}`}
        title={f?.label}
        onClick={() => setOpen((v) => !v)}
        className={
          f
            ? `inline-flex h-7 shrink-0 items-center gap-1 rounded-chip px-2 text-[12px] font-medium whitespace-nowrap tabular-nums transition hover:brightness-95 ${FINISH_TONE[f.tone]} ${focus}`
            : `inline-flex h-7 shrink-0 items-center gap-1 rounded-chip border border-dashed border-line-strong px-2 text-[12px] font-medium whitespace-nowrap text-muted transition hover:border-solid hover:text-ink ${focus}`
        }
      >
        <Flag aria-hidden className="size-3.5" strokeWidth={1.75} />
        {f ? (f.days === 0 ? 'Today' : f.left) : 'Deadline'}
      </button>
      {open && (
        <DatePopover
          anchor={button}
          value={card.deadline}
          todayKey={todayKey}
          label={`Finish “${card.title}” by`}
          min={todayKey}
          onClose={close}
          onPick={(next) => {
            close(true)
            if (next !== (card.deadline ?? null)) void toast.run(() => updateCard(card.id, { deadline: next }))
          }}
        />
      )}
    </>
  )
}
