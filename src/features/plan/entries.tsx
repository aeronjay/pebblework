// One thing that can be planned (a quest, a loose end, a stage, or one subtask of a stage), as the plan sheet and its
// picker show it.
import { CornerDownRight, Layers, Pin } from 'lucide-react'
import type { ReactNode } from 'react'
import type { PlanSlot, QuestCategory, Task } from '../../db/types'
import type { StageItem } from '../board/repo'
import { formatDayInline } from '../quests/components/describe'
import type { QuestItem } from '../quests/hooks'
import { CATEGORY } from '../quests/meta'
import { planDayKey, planKind, type PlanDay } from './model'

export type EntryKind = 'quest' | 'task' | 'stage' | 'subtask'

export interface Entry {
  key: string // slotKey
  kind: EntryKind
  ref: Pick<PlanSlot, 'questId' | 'taskId' | 'cardId' | 'subtaskId'>
  title: string
  icon: ReactNode
  label: string // "Main Quest", "Loose end", "Stage", "Subtask"
  labelColor?: string
  sub: string // in the picker: when it's due, or where it lives
  note: string // in the plan: what saving will do to it, or where it lives
  dueTime?: string
  stage?: StageItem // stages and subtasks: the stage
  category?: QuestCategory // quests: their list
  project?: boolean // a project quest: a folder of stages in the picker
  group?: string // quests in the picker: when it's due ("Due today", "Missed", "No date")
}

export function questEntry(item: QuestItem, todayKey: string, day: PlanDay): Entry {
  const q = item.quest
  const meta = CATEGORY[q.category]
  const due = q.dueDate ? formatDayInline(q.dueDate, todayKey) : ''
  const kind = planKind(item, day === 'tomorrow' ? planDayKey(todayKey, 'tomorrow') : undefined)
  const [sub, note] =
    kind === 'project'
      ? ['a work session on its board', 'Project: a work session on its board']
      : kind === 'moved'
        ? [`due ${due}`, `Moves to ${day} (was due ${due})`]
        : kind === 'redo'
          ? [`was due ${due}`, `Missed ${due}: saving redoes it ${day}`]
          : ['', '']
  return {
    key: `q:${q.id}`,
    kind: 'quest',
    ref: { questId: q.id },
    title: q.title,
    icon: <meta.Icon aria-hidden className="size-full" />,
    label: meta.label,
    labelColor: meta.ink,
    sub,
    note,
    dueTime: q.dueTime,
    category: q.category,
    project: kind === 'project',
  }
}

// A loose end's date is only a reminder, so planning one changes nothing but giving it a time.
export function taskEntry(task: Task, todayKey: string): Entry {
  const late = !!task.dueDate && task.dueDate < todayKey
  const due = task.dueDate ? formatDayInline(task.dueDate, todayKey) : ''
  const sub = !task.dueDate ? '' : late ? `was due ${due}` : `due ${due}`
  return {
    key: `t:${task.id}`,
    kind: 'task',
    ref: { taskId: task.id },
    title: task.title,
    // Not a circle: in the picker it sits beside the pick circle and read as a second checkbox.
    icon: <Pin aria-hidden className="size-full text-muted" strokeWidth={1.75} />,
    label: 'Loose end',
    sub,
    note: sub ? `Loose end, ${sub}` : 'Loose end',
  }
}

// A stage: planning it gives the whole card a time. Nothing about the card changes. (Its deadline shows as a chip
// beside it, so it isn't repeated here.)
export function stageEntry(stage: StageItem): Entry {
  const meta = CATEGORY[stage.quest.category]
  return {
    key: `c:${stage.card.id}`,
    kind: 'stage',
    ref: { cardId: stage.card.id },
    title: stage.card.title,
    icon: <Layers aria-hidden className="size-full" style={{ color: meta.color }} strokeWidth={1.75} />,
    label: 'Stage',
    labelColor: meta.ink,
    sub: stage.quest.title,
    note: `Stage of ${stage.quest.title}`,
    stage,
  }
}

export function subtaskEntry(stage: StageItem, subtaskId: string): Entry | undefined {
  const sub = stage.card.subtasks.find((s) => s.id === subtaskId)
  if (!sub) return undefined
  return {
    key: `s:${stage.card.id}:${sub.id}`,
    kind: 'subtask',
    ref: { cardId: stage.card.id, subtaskId: sub.id },
    title: sub.title,
    icon: <CornerDownRight aria-hidden className="size-full text-faint" strokeWidth={1.75} />,
    label: 'Subtask',
    sub: stage.card.title,
    note: `Part of “${stage.card.title}”, ${stage.quest.title}`,
    stage,
  }
}
