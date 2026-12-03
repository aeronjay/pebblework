// Sync-ready records: client-generated UUIDs, timestamps, soft deletes, device id.
export interface Meta {
  createdAt: string
  updatedAt: string
  deletedAt?: string
  deviceId: string
}

export type GoalType = 'habit' | 'project' | 'numeric'
export type GoalStatus = 'active' | 'paused' | 'completed' | 'archived'

export type HabitSchedule =
  | { kind: 'daily' }
  | { kind: 'weekly'; timesPerWeek: number }
  | { kind: 'weekdays'; days: number[] } // 0 = Sunday

export interface NumericTarget {
  amount: number
  unit: string
  chunk: number // award a marble every `chunk` units
}

export interface Reminder {
  time: string // "HH:mm"
  days?: number[]
}

export interface Goal extends Meta {
  id: string
  type: GoalType
  title: string
  color: string
  identity?: string
  intention?: string
  status: GoalStatus
  deadline?: string
  schedule?: HabitSchedule
  target?: NumericTarget
  reminders?: Reminder[]
}

export interface Milestone extends Meta {
  id: string
  goalId: string
  title: string
  order: number
  completedAt?: string
}

export type Mood = 1 | 2 | 3 | 4 | 5

export interface CheckIn extends Meta {
  id: string
  goalId: string
  at: string
  amount?: number
  note?: string
  mood?: Mood
}

export type MarbleReason =
  | 'checkin'
  | 'chunk'
  | 'milestone'
  | 'streak'
  | 'goal_complete'
  | 'weekly_review'
  | 'starter'

export type Rarity = 'normal' | 'golden' | 'mythic'

// Append-only; the source of truth for jar contents.
export interface MarbleEvent extends Meta {
  id: string
  jarId: string
  goalId?: string
  reason: MarbleReason
  sourceId?: string
  count: number
  rarity: Rarity
  color: string
  at: string
}

export interface MarbleSnapshot {
  x: number
  y: number
  angle: number
  color: string
  rarity: Rarity
}

export type JarKind = 'goal' | 'quest'

export interface Jar extends Meta {
  id: string
  kind?: JarKind // undefined = 'goal' (pre-quest data)
  capacity: number // goal jars: marbles; quest jars: stone weight units, frozen once the first stone lands
  label?: string
  startedAt: string
  sealedAt?: string
  skin?: string
  snapshot?: MarbleSnapshot[]
}

export interface StreakState extends Meta {
  goalId: string
  current: number
  best: number
  freezeTokens: number
  lastPeriod: string
}

export interface WeeklyReview extends Meta {
  id: string
  weekStart: string
  wentWell?: string
  inTheWay?: string
  tweak?: string
}

export type UnlockKind = 'marble_skin' | 'jar_style' | 'shelf_bg'

export interface Unlock extends Meta {
  id: string
  kind: UnlockKind
  key: string
  unlockedAt: string
}

export interface Settings {
  id: 'settings'
  jarCapacity: number
  sound: boolean
  haptics: boolean
  quietHours?: [string, string]
  weeklyReviewDay: number
  theme: 'system' | 'light' | 'dark'
  lastExportAt?: string
  backupSnoozedUntil?: string // ISO; the Home backup reminder stays quiet until then
  inProgressOrder?: string[] // card ids in the user's order for Home's In progress strip; unset = automatic
  looseEndOrder?: string[] // task ids in the user's order for Home's Loose ends; unset = by deadline
  autoClaim?: boolean // stones drop by themselves a few seconds after something is finished; unset = on
  reminders?: ReminderSettings // unset = off
  planAlarm?: boolean // ring and show an alarm at each planned start time while the app is open; unset = on
}

// Nudges to open the app. Notifications only fire while Pebblework is open somewhere (a tab or the installed app):
// there's no server to push from.
export interface ReminderSettings {
  enabled: boolean
  morning: string // "HH:mm": what today asks for
  evening: string // "HH:mm": what's still open, or plan tomorrow
}

export type QuestCategory = 'dq' | 'mq' | 'sq'

// A daily quest's weekdays (0 = Sunday), in effect from `from` (a dayKey) until the next span. Edits append a span
// from today, so past days keep the schedule they had.
export interface ScheduleSpan {
  from: string
  days: number[] // sorted, unique, 1–7 entries; all 7 = every day
}

export interface Quest extends Meta {
  id: string
  category: QuestCategory
  title: string
  order: number
  startDate: string // dayKey; DQ active from this day. For MQ/SQ = creation day.
  schedule?: ScheduleSpan[] // DQ only, sorted by `from`; unset = every day
  dueDate?: string // dayKey; MQ/SQ only
  dueTime?: string // "HH:mm", optional, display only
  note?: string
  redoneAs?: string // set on a missed quest when "Do it today" copied it; the copy's id
  isProject?: boolean // MQ/SQ only: has a kanban board; never assigned to a day (dueDate = display-only deadline)
  projectDoneAt?: string // ISO, set by completeProject
  archivedAt?: string // ISO, set by archiveProject (completed projects only); hides it from Projects' main grid and Home
  identityId?: string // the "who I'm becoming" statement this quest votes for; a missing/deleted identity = unlinked
  projectOrder?: number // projects only: manual position on the Projects grid (unset = auto, after ordered ones)
}

export type CompletionKind = 'quest' | 'card' | 'subtask' | 'project'

export interface QuestCompletion extends Meta {
  id: string // quest: `${questId}:${dayKey}`; card: `card:${cardId}`; subtask: `subtask:${cardId}:${subtaskId}`; project bonus: `project:${questId}`
  questId: string // for card/project completions: the project quest
  category: QuestCategory // denormalized so stones survive quest deletion
  dayKey: string
  completedAt: string
  kind?: CompletionKind // undefined = 'quest'
  cardId?: string // card and subtask completions only
  units?: number // stone weight units; default 1, project bonus 3
  claimedAt?: string // ISO; set by claimAll. A claimed completion is permanent (never withdrawn or un-completed).
  claimJarId?: string // quest jar that received the day's first stone in that claim
}

export interface BoardColumn extends Meta {
  id: string
  questId: string
  title: string
  order: number // the live column with the highest order is the "done" column
}

export interface Subtask {
  id: string
  title: string
  done: boolean
}

export interface Card extends Meta {
  id: string
  questId: string
  columnId: string
  title: string
  order: number // within its column
  note?: string
  dueDate?: string // dayKey; reminder only, never blocks a day
  deadline?: string // dayKey; "finish by": the stage's own deadline, set on purpose (unlike the reminder above)
  subtasks: Subtask[]
  doneAt?: string // ISO when the card last entered the done column
}

// One row per day that has been claimed at least once. A day can be claimed again when completions land after a
// claim (only the new ones drop stones); completion.claimedAt is the source of truth for what's been claimed.
export interface DayClaim extends Meta {
  dayKey: string // primary key
  jarId: string // jar that received the day's first-ever stone
  claimedAt: string // latest claim of this day
  weight: number // Σ weight claimed for this day, over all claims
}

export interface Stone extends Meta {
  id: string
  jarId: string
  dayKey: string
  category: QuestCategory
  weight: 1 | 2 | 3
  rarity: Rarity
  at: string // ISO claim time, staggered 1ms per stone; order = (at, id) = drop order
  starter?: true // carried into a fresh jar when the last one sealed (a head start), not earned by a completion
}

// One thing given a start time in the morning plan: an implementation intention ("at 9:00 I'll …"), with an optional
// fallback for when the day doesn't go to plan.
export interface PlanSlot {
  questId?: string // a quest or project…
  taskId?: string // …or a loose end…
  cardId?: string // …or a stage (a project board card); exactly one of the three is set
  subtaskId?: string // with cardId: one subtask of that stage rather than the whole stage
  time: string // "HH:mm"
  ifThen?: string // "If it slips, I'll …"
}

// One thing promised in a day's plan. Kept = finished on that day; anything else is broken once the day is over.
// `title` is copied so the record survives the quest or loose end being deleted.
export interface PromiseItem {
  key: string // the slot's key: "q:<id>" / "t:<id>" / "c:<cardId>" / "s:<cardId>:<subtaskId>"
  title: string
  brokenAt?: string // taken out of the plan after it was promised
}

// A day's plan: a few quests with start times, not the whole day. `skipped` = "Not today" (the prompt stays quiet).
// Usually made the evening before; `reviewedAt` = looked over (or changed) on the day itself.
// Saving a plan promises what's on it (`promise`). Times can move freely; taking a promised thing out breaks it.
export interface DayPlan extends Meta {
  dayKey: string // primary key
  slots: PlanSlot[] // at most MAX_PLAN_SLOTS, sorted by time
  skipped?: boolean
  reviewedAt?: string
  promisedAt?: string // first promise made for this day
  promise?: PromiseItem[] // everything ever promised for this day, including what was taken out since
  note?: string // the day's free-form note, written with the plan
}

// Free-form note. `questId` optionally links it to a project quest; the link survives the quest's deletion.
export interface Note extends Meta {
  id: string
  title: string
  body: string
  pinned?: boolean
  questId?: string
}

// A goal that quests and projects can be linked to (Quest.identityId). Two kinds share the table:
// - identity (kind unset): "who I'm becoming", ongoing, e.g. "someone who moves every day"
// - outcome: something with a finish line, e.g. "Pass the board exam", with an optional target day
export type GoalKind = 'outcome'

export interface Identity extends Meta {
  id: string
  statement: string // the identity statement, or the outcome's name
  why?: string
  order: number
  kind?: GoalKind // unset = identity
  targetDate?: string // dayKey; outcomes only
  achievedAt?: string // ISO; outcomes only. An achieved goal leaves Home but keeps its history.
}

export type FocusRating = 1 | 2 | 3 | 4 | 5

// One focus session on one task. Running while `endedAt` is unset; the timer is `focusMs` (banked time) plus the
// stretch since `resumedAt` (unset = paused), so a session survives reloads and pauses never count.
export interface FocusSession extends Meta {
  id: string
  dayKey: string // the day it started
  task: string // the task's title when the session started
  questId?: string // the quest it was for, or the card's project
  cardId?: string // the board card it was for
  plannedMin: number // 0 = open-ended
  startedAt: string
  resumedAt?: string
  focusMs: number
  endedAt?: string
  rating?: FocusRating // "How focused did that feel?", the user's own call
  parked: string[] // stray thoughts written down mid-session
  awayCount: number // times the tab was hidden while the timer ran
}

export interface Task extends Meta {
  id: string
  title: string
  note?: string
  dueDate?: string // dayKey; reminder only
  completedAt?: string
  marbleAwardedAt?: string
}
