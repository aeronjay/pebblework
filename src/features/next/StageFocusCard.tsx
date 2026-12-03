import { ArrowUpRight, Layers, Play } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import { href, navigate } from '../../app/router'
import type { PlanSlot } from '../../db/types'
import { moveCard, toggleSubtask, type StageItem } from '../board/repo'
import { FinishByControl } from '../board/components/FinishBy'
import { moveMessage } from '../board/components/model'
import { DEFAULT_DURATION } from '../focus/model'
import { startSession } from '../focus/repo'
import { useToast } from '../quests/components/toastContext'
import { CATEGORY } from '../quests/meta'
import { TickBox } from '../tasks/LooseEnds'
import { stageFocus } from './model'

const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface'
const quiet = `rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted transition hover:bg-sunken hover:text-ink ${focus}`

// "What I need to do": under Next up, the stage you're in the middle of (planned today, closest to its deadline, or
// already started) and the one step on it to take next, so the bigger work stays in view on days the quest list fills
// up with other things. Ticking the step checks it off and the next one moves up. "Not now" shows the next stage, for
// this visit only.
export function StageFocusCard({ todayKey, slots, stages }: { todayKey: string; slots: PlanSlot[]; stages: StageItem[] }) {
  const reduce = useReducedMotion()
  const toast = useToast()
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const all = stageFocus({ todayKey, slots, stages })
  const list = all.filter((f) => !skipped.has(f.stage.card.id))
  const pick = list[0] ?? all[0]
  if (!pick) return null
  const { stage, next, reason } = pick
  const { card, quest, column, columns, subtasks } = stage
  const meta = CATEGORY[quest.category]
  const pct = subtasks.total ? subtasks.done / subtasks.total : 0

  async function tickNext() {
    if (!next || busy) return
    setBusy(true)
    const r = await toast.run(() => toggleSubtask(card.id, next.id, true))
    if (r?.awarded) toast.show('+1 stone for today — claim it on the calendar', 'info')
    setBusy(false)
  }

  async function finish() {
    const done = columns[columns.length - 1]
    if (!done || busy) return
    setBusy(true)
    const r = await toast.run(() => moveCard(card.id, done.id, Number.MAX_SAFE_INTEGER))
    const message = r && moveMessage(r, true)
    if (message) toast.show(message, 'info')
    setBusy(false)
  }

  async function start() {
    if (busy) return
    setBusy(true)
    const ok = await toast.run(async () => {
      await startSession({ task: next ? `${card.title}: ${next.title}` : card.title, plannedMin: DEFAULT_DURATION, questId: quest.id, cardId: card.id })
      return true
    })
    setBusy(false)
    if (ok) navigate(href.focus)
  }

  return (
    <section aria-label="What I need to do" className="rounded-card border border-line bg-surface px-5 py-4 sm:px-6">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={card.id}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: reduce ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <p className="flex items-center gap-2 text-[13px] font-semibold text-muted">
            <Layers aria-hidden className="size-4 shrink-0" style={{ color: meta.color }} strokeWidth={2} />
            What I need to do
            <span className="min-w-0 truncate font-normal">{reason}</span>
          </p>
          <div className="mt-1.5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-[21px] leading-[1.2] font-normal tracking-[-0.01em] text-pretty break-words text-ink">{card.title}</h2>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
                <meta.Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{quest.title}</span>
                <span aria-hidden className="text-faint">·</span>
                <span className="shrink-0">{column.title}</span>
              </p>
            </div>
            <FinishByControl card={card} todayKey={todayKey} />
          </div>

          {subtasks.total > 0 && (
            <div className="mt-3 flex items-center gap-2.5 text-[12.5px] text-muted tabular-nums">
              <span aria-hidden className="h-1 min-w-0 flex-1 overflow-hidden rounded-chip bg-ink/10">
                <span className="block h-full rounded-chip transition-[width] duration-300" style={{ width: `${pct * 100}%`, background: meta.color }} />
              </span>
              <span>
                {subtasks.done}/{subtasks.total} steps
              </span>
            </div>
          )}

          <div className="mt-3 rounded-control bg-sunken/60 px-3 py-2.5">
            {next ? (
              <div className="flex items-start gap-3">
                <div className="grid w-[22px] shrink-0 justify-items-center">
                  <TickBox ticked={false} label={next.title} onClick={() => void tickNext()} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-muted">Next step</p>
                  <p className="text-[15px] leading-snug font-medium break-words text-ink">{next.title}</p>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] text-muted">
                  {subtasks.total ? 'Every step is done. Finish the stage?' : 'No steps yet. Break it down on its board, or finish it when it’s done.'}
                </p>
                <button type="button" disabled={busy} onClick={() => void finish()} className={`rounded-lg bg-ink px-3 py-1.5 text-[13px] font-semibold text-canvas transition hover:opacity-90 disabled:opacity-60 ${focus}`}>
                  Move to Done
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void start()}
          className={`inline-flex items-center gap-2 rounded-control border border-line-strong bg-surface py-1.5 pr-3 pl-2.5 text-[13.5px] font-semibold text-ink transition hover:bg-sunken disabled:opacity-60 ${focus}`}
        >
          <Play aria-hidden className="size-3.5" strokeWidth={2.25} fill="currentColor" />
          Focus, {DEFAULT_DURATION} min
        </button>
        <span className="ml-auto flex items-center gap-0.5">
          <a href={href.board(quest.id)} className={`inline-flex items-center gap-1 ${quiet}`}>
            Open board
            <ArrowUpRight aria-hidden className="size-3.5" strokeWidth={1.75} />
          </a>
          {all.length > 1 && (
            <button
              type="button"
              onClick={() => setSkipped((s) => (list.length > 1 ? new Set([...s, card.id]) : new Set()))}
              className={quiet}
            >
              Not now
            </button>
          )}
        </span>
      </div>
    </section>
  )
}
