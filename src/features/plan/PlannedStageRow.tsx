import { ArrowUpRight } from 'lucide-react'
import { motion } from 'motion/react'
import { href } from '../../app/router'
import { moveCard, toggleSubtask, type StageItem } from '../board/repo'
import { FinishByBadge } from '../board/components/FinishBy'
import { moveMessage } from '../board/components/model'
import { PlanLine, type RowPlan } from '../quests/components/PlanLine'
import { useToast } from '../quests/components/toastContext'
import { CATEGORY } from '../quests/meta'
import { TickBox } from '../tasks/LooseEnds'

// A stage (or one subtask of it) in today's plan, on the Today list at its time. Ticking a stage moves it into its
// board's done column, as dragging it there would (unticking moves it back one column); ticking a subtask checks it
// off. Either way it stays here, ticked, so the plan reads as done.
export function PlannedStageRow({ stage, subtaskId, todayKey, plan }: { stage: StageItem; subtaskId?: string; todayKey: string; plan: RowPlan }) {
  const toast = useToast()
  const { card, quest, columns } = stage
  const sub = subtaskId ? card.subtasks.find((s) => s.id === subtaskId) : undefined
  const title = sub?.title ?? card.title
  const done = sub ? sub.done : stage.done
  const meta = CATEGORY[quest.category]

  async function tick() {
    if (sub) {
      const r = await toast.run(() => toggleSubtask(card.id, sub.id))
      if (r?.awarded) toast.show('+1 stone for today — claim it on the calendar', 'info')
      else if (r?.withdrawn) toast.show('Subtask unchecked — today’s stone was returned.', 'info')
      return
    }
    const to = done ? columns[columns.length - 2] : columns[columns.length - 1]
    if (!to) return
    const r = await toast.run(() => moveCard(card.id, to.id, Number.MAX_SAFE_INTEGER))
    const message = r && moveMessage(r, !done)
    if (message) toast.show(message, 'info')
  }

  return (
    <motion.li layout="position" initial={false} exit={{ opacity: 0, height: 0, transition: { duration: 0.18 } }} className="group/row relative">
      <div className="relative flex items-start gap-3 rounded-control px-3 py-2.5 transition-colors duration-150 hover:bg-sunken/55 has-[:focus-visible]:bg-sunken/55">
        <div className="grid w-[22px] shrink-0 justify-items-center">
          <TickBox ticked={done} label={title} onClick={() => void tick()} />
        </div>
        <div className="min-w-0 flex-1">
          <p
            className={`text-[15px] leading-[22px] font-medium break-words line-through transition-[color,text-decoration-color] duration-300 ${
              done ? 'text-faint decoration-faint/80' : 'text-ink decoration-transparent'
            }`}
          >
            {title}
          </p>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-muted">
            <span className="min-w-0 truncate">
              <span className="font-medium" style={{ color: meta.ink }}>
                {sub ? 'Subtask' : 'Stage'}
              </span>
              {sub ? <>, of “{card.title}”</> : null}
              {', '}
              <a
                href={href.board(quest.id)}
                className="rounded-sm underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {quest.title}
                <ArrowUpRight aria-hidden className="ml-0.5 inline size-3 align-[-1px]" strokeWidth={2} />
              </a>
            </span>
            <FinishByBadge deadline={card.deadline} todayKey={todayKey} done={stage.done} />
          </p>
          <PlanLine plan={plan} title={title} done={done} />
        </div>
      </div>
    </motion.li>
  )
}
