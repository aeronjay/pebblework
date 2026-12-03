// A plan slot's identity, shared by everything that reads plans. No imports beyond types, so the quest, task and
// board repos can use it without an import cycle.
import type { PlanSlot } from '../../db/types'

export type SlotRef = Pick<PlanSlot, 'questId' | 'taskId' | 'cardId' | 'subtaskId'>

// "q:<questId>" / "t:<taskId>" / "c:<cardId>" (a whole stage) / "s:<cardId>:<subtaskId>" (one subtask of it).
export function slotKey(s: SlotRef): string {
  if (s.questId) return `q:${s.questId}`
  if (s.taskId) return `t:${s.taskId}`
  return s.subtaskId ? `s:${s.cardId}:${s.subtaskId}` : `c:${s.cardId}`
}

// The card a stage or subtask key points at ("c:<id>" / "s:<id>:<sub>"), else undefined.
export function cardIdOfKey(key: string): string | undefined {
  if (key.startsWith('c:')) return key.slice(2)
  if (key.startsWith('s:')) return key.slice(2).split(':')[0]
  return undefined
}
