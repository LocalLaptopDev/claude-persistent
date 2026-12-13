import type { Run } from '../types'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

const UNITS: Record<string, number> = { m: MINUTE, h: HOUR, d: DAY }
const PIECE =
  /^(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|hr|h|days?|d)(?![a-z])[\s,]*/i

/** Splits "2h30m make the game better" into a duration and the rest. */
export function parseArgs(args: string): { ms: number | null; goal: string } {
  let rest = args.trim().replace(/^for\s+(?=\d)/i, '')
  const bare = /^(\d+(?:\.\d+)?)$/.exec(rest)

  // A number alone is hours.
  if (bare) {
    const ms = Number(bare[1]) * HOUR

    return ms > 0 ? { ms, goal: '' } : { ms: null, goal: '' }
  }

  let ms = 0

  for (let hit = PIECE.exec(rest); hit; hit = PIECE.exec(rest)) {
    ms += Number(hit[1]) * (UNITS[(hit[2] ?? 'm').charAt(0).toLowerCase()] ?? 0)
    rest = rest.slice(hit[0].length)
  }

  return ms > 0
    ? { ms, goal: rest.trim() }
    : { ms: null, goal: args.trim() }
}

export function span(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / MINUTE))
  const h = Math.floor(total / 60)
  const m = total % 60

  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** Each pass looks at the work from a different side, so it doesn't circle. */
const LENSES = [
  'FINISH IT. Hunt for anything unfinished: stubs, TODOs, placeholders, fake data, dead buttons, missing states, things promised earlier and never done. Finish them for real.',
  'USE IT. Actually run it, or read it start to finish, the way the user would. For anything visual, take screenshots and look at them. Write down everything that feels off, broken, ugly or confusing, then fix the worst of it.',
  'ADD DETAIL. Find the parts that are thin, generic or plain and make them rich and specific. This is the pass for "make it more real": texture, depth, polish, believable content, the small touches people notice.',
  'ADD WHAT IS MISSING. Guess the next three things the user would ask for after seeing this, and build the most valuable one completely.',
  'BREAK IT. Try odd inputs, edge cases, slow paths, empty and huge cases. Fix the real bugs and the real slowness you find, and check the fixes.',
  'RAISE THE BAR. Look at how the best examples of this kind of thing do it, researching if that helps. Pick the biggest gap between them and this, and close it.',
]

const about = (run: Run) =>
  run.goal === ''
    ? 'The goal: the work this conversation is about, as the user described it.'
    : `The goal, in the user's words:\n${run.goal}`

const steers = (run: Run) =>
  run.steers.length === 0
    ? ''
    : `\n\nThe user also said, during this run (newest last):\n${run.steers.map(s => `- ${s}`).join('\n')}`

const RULES = `Rules for persistent mode:
- The user is away. Don't ask questions: pick the sensible option and mention it at the end.
- Stay on the goal. Better and deeper, not sprawling or unrelated. Don't undo good work or rewrite things only to change them.
- Every pass has to leave the work visibly better. "Nothing needed fixing" is not a result: if this angle finds nothing, take another one. Small scope in the first request is a starting point, not a ceiling.
- Do one substantial improvement properly, then verify it by running or looking at it. Leave everything working at the end of the pass.
- Time left is no permission. Anything irreversible, public or costing money (pushing, publishing, deploying, sending messages, deleting the user's files, buying) still needs the user to have asked for it. Otherwise leave it for the final report.
- If background work is still running, improve something else meanwhile.
- End with one or two plain sentences: what changed, and the weakest part that remains. The next pass reads that.`

const lensOf = (run: Run) => LENSES[(run.pass - 1) % LENSES.length] ?? ''

const WRAP_LINE =
  'Persistent mode: time is up. Finish what is half done, check it, and report.'

/** The first line of a pass, all the chat shows of it. */
const passLine = (run: Run, now: number) =>
  `Persistent mode, pass ${run.pass} (${span(run.deadline - now)} left): ${lensOf(run).split('.')[0]?.toLowerCase()}. Keep improving the work, following the persistent mode instructions.`

export function passPrompt(run: Run, now: number): string {
  const log =
    run.log.length === 0
      ? ''
      : `\n\nWhat recent passes reported (newest last):\n${run.log.map(s => `- ${s}`).join('\n')}`
  const stuck =
    run.idlePasses === 0
      ? ''
      : '\n\nThe last pass changed nothing. It is not finished just because it works: look at the real files or output again with fresh eyes and pick something more ambitious.'

  return `${passLine(run, now)}

Instructions for this persistent mode pass. The user turned this mode on.

${about(run)}${steers(run)}${log}${stuck}

Look at the current state of the work first, critically, as a demanding user seeing it for the first time. If it isn't built yet, or something is broken, do that first. Otherwise this pass's angle is:
${lensOf(run)}

${RULES}`
}

export function wrapPrompt(run: Run): string {
  return `${WRAP_LINE}

Start nothing new.

${about(run)}${steers(run)}

Finish or back out whatever is half done, then check that the whole thing works. Then report to the user, who has been away: what is better now than at the start, how to see it, choices you made for them, and anything that is still weak or needs their decision. Be honest about what you did not verify.`
}

export const ARMED_NOTE = `Persistent mode is on. Do this request properly now. When you finish you will be prompted again, automatically, to keep improving it until the user's time runs out. The user may be away, so don't stop to ask questions.`
