// Deleting a quest, loose end, stage or subtask takes it out of the plans for today and later, promise included: you
// changed your mind about doing it at all, which isn't the same as breaking a promise to do it. Past days keep their
// record as it was. Kept apart from plan/repo so the quest, task and board repos can call it without an import cycle.
import { touch, type MarbleDB } from '../../db/db'
import type { DayPlan } from '../../db/types'
import { slotKey } from './slot'

// Call inside a transaction that includes `dayPlans`. `key` = the slot key (see slotKey); `alsoUnder` = forget every
// key starting with it too (a deleted stage takes its subtasks with it: "s:<cardId>:").
export async function forgetInPlans(key: string, fromDay: string, now: Date, database: MarbleDB, alsoUnder?: string): Promise<void> {
  const iso = now.toISOString()
  const gone = (k: string) => k === key || (!!alsoUnder && k.startsWith(alsoUnder))
  const plans = await database.dayPlans.where('dayKey').aboveOrEqual(fromDay).toArray()
  for (const p of plans) {
    if (p.deletedAt) continue
    const inSlots = p.slots.some((s) => gone(slotKey(s)))
    const inPromise = p.promise?.some((x) => gone(x.key))
    if (!inSlots && !inPromise) continue
    const next: DayPlan = { ...touch(p, iso), slots: p.slots.filter((s) => !gone(slotKey(s))) }
    const promise = (p.promise ?? []).filter((x) => !gone(x.key))
    if (promise.length) next.promise = promise
    else delete next.promise
    await database.dayPlans.put(next)
  }
}
