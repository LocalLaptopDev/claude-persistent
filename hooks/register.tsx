import type { EngineInterface, Register } from 'claude-code'

import type { Run } from '../types'
import { ARMED_NOTE, DAY, parseArgs, passPrompt, span, wrapPrompt } from './text'

const RUN = { plugin: 'persistent', key: 'run' } as const
const LIVE = { plugin: 'persistent', key: 'live' } as const

const EFFORT = { plugin: 'persistent', key: 'effort' } as const
const MENU = { plugin: 'persistent', key: 'menu' } as const

const PANE = 'effort'
const CLASSIC = 'classic'
/** The /effort menu, in order. The levels are Claude Code's own. */
const LEVELS: Record<string, string> = {
  low: 'Quick, straightforward work',
  medium: 'Balanced',
  high: 'Thorough, with more testing',
  xhigh: 'Extended reasoning',
  max: 'Deepest reasoning, slowest',
  persistent: 'Keeps improving until time is up',
}

const MINUTE = 60_000
const TICK = 15_000
const MAX_WAIT = 30 * MINUTE
const CHOICES: Record<string, number> = {
  'All day (24 hours)': DAY,
  '8 hours': 8 * 60 * MINUTE,
  '2 hours': 120 * MINUTE,
  '30 minutes': 30 * MINUTE,
}
const HELP =
  'Use /persistent [time] [what to work on], for example /persistent 2h make the game look more real. Also: /persistent status, stop, resume.'

const cut = (text: string, size: number) =>
  text.length > size ? `${text.slice(0, size)}...` : text
const tail = (text: string, size: number) =>
  text.length > size ? `...${text.slice(-size)}` : text

// A prompt of ours is queued and its turn has not started.
let isQueued = false
let toolCalls = 0
let quietTicks = 0

const save = ($: EngineInterface, run: Run | null) =>
  $.state.set(RUN, run, { lasts: 'transcript' })

/** The run of this conversation: one left over from before /clear is not. */
const load = async ($: EngineInterface): Promise<Run | null> => {
  const { value } = await $.state.get(RUN)

  return value && value.sessionId === (await $.session.id()) ? value : null
}

/**
 * Sends a prompt whose first line is all the chat shows: the rest goes in a row
 * only the model reads, or in the prompt itself if that row is refused.
 */
const send = async ($: EngineInterface, text: string) => {
  const cutAt = text.indexOf('\n')
  const rest = { type: 'text', text: text.slice(cutAt).trim() } as const
  const isHidden = await $.session
    .append({ message: { type: 'user', content: [rest] } })
    .then(row => !('deny' in row))
    .catch(() => false)

  await $.prompt.submit({ text: isHidden ? text.slice(0, cutAt) : text })
}

const submit = ($: EngineInterface, text: string) => {
  if (isQueued) return
  isQueued = true
  const done = () => {
    isQueued = false
  }
  // From a timer: the engine refuses a prompt sent from inside a command's hook.
  // Not awaited: it resolves when the turn starts, after the caller is done.
  $.clock.after(100, () => void send($, text).then(done, done))
}

/** Starts the next pass, or the last one when the time is up. */
const advance = async ($: EngineInterface, run: Run) => {
  if (isQueued) return
  const now = await $.clock.now()
  toolCalls = 0
  quietTicks = 0

  if (now >= run.deadline) {
    await save($, { ...run, phase: 'wrapping' })
    submit($, wrapPrompt(run))

    return
  }

  const next: Run = { ...run, phase: 'working', pass: run.pass + 1, retryAt: 0 }
  await save($, next)
  submit($, passPrompt(next, now))
}

const finish = async ($: EngineInterface, run: Run, why: string) => {
  await save($, null)
  $.ui.toast(`Persistent mode ended: ${why}`)
  $.ui.log(
    `Persistent mode ended after ${run.pass} ${run.pass === 1 ? 'pass' : 'passes'}: ${why}`,
  )
}

const start = async ($: EngineInterface, args: string) => {
  const { ms, goal } = parseArgs(args)
  let durationMs = ms

  if (durationMs === null) {
    // The old run must not answer this question or carry on behind it.
    await save($, null)
    const answer = await $.ui
      .ask('How long should Claude keep working? (Esc = all day)', {
        options: Object.keys(CHOICES),
        header: 'Persistent',
      })
      .catch(() => '')
    durationMs = CHOICES[answer] ?? parseArgs(answer).ms ?? DAY
  }

  const now = await $.clock.now()
  const isArmed = goal === '' && (await $.session.turns()) === 0
  const run: Run = {
    id: `${now}`,
    sessionId: await $.session.id(),
    phase: isArmed ? 'armed' : 'working',
    goal,
    durationMs,
    startedAt: now,
    deadline: now + durationMs,
    pass: 0,
    retryAt: 0,
    failures: 0,
    idlePasses: 0,
    steers: [],
    log: [],
  }
  await $.state.set(LIVE, run.id)
  await save($, run)

  if (isArmed) {
    return `Persistent mode is on for ${span(durationMs)}. Type what you want made and the clock starts.`
  }

  await advance($, run)

  return `Persistent mode is on for ${span(durationMs)}. Esc pauses it, /persistent stop ends it.`
}

const command = async ($: EngineInterface, args: string) => {
  const word = args.trim().toLowerCase()

  if (word === 'help') return HELP
  if (!['stop', 'off', 'status', 'resume'].includes(word)) {
    return start($, args)
  }

  const run = await load($)

  if (run === null) return `Persistent mode is off. ${HELP}`

  if (word === 'resume') {
    if (run.phase !== 'paused' && run.phase !== 'waiting') {
      return 'Persistent mode is already running.'
    }
    await $.state.set(LIVE, run.id)
    await advance($, { ...run, failures: 0 })

    return 'Persistent mode resumed.'
  }

  if (word === 'status') {
    const left = span(run.deadline - (await $.clock.now()))
    const log = run.log.map(line => `- ${line}`).join('\n')

    return `Persistent mode: ${run.phase}, pass ${run.pass}, ${left} left.${log && `\n${log}`}`
  }

  await save($, null)

  return 'Persistent mode is off. A pass already running will finish; press Esc to cut it short.'
}

/** How long to hold off after a failed turn: the usage limit's reset, if hit. */
const holdUntil = async ($: EngineInterface, failures: number) => {
  const now = await $.clock.now()
  const { rateLimits } = await $.session.usage()
  const resets = rateLimits
    .filter(one => one.percentUsed >= 99 && one.resetsAt)
    .map(one => Date.parse(one.resetsAt ?? ''))
    .filter(at => at > now)

  return resets.length > 0
    ? Math.max(...resets) + MINUTE
    : now + Math.min(MINUTE * 2 ** (failures - 1), MAX_WAIT)
}

const tick = async ($: EngineInterface) => {
  const run = await load($)

  if (run === null || run.phase === 'armed') return

  // Came back with a resumed conversation: the person says when to go on.
  if ((await $.state.get(LIVE)).value !== run.id) {
    if (run.phase !== 'paused') await save($, { ...run, phase: 'paused' })

    return
  }

  const now = await $.clock.now()

  if (run.phase === 'paused') {
    if (now >= run.deadline) await finish($, run, 'time ran out while paused')

    return
  }

  const { state } = await $.session.info()
  const isIdle = state?.status === 'idle' && !isQueued
  quietTicks = isIdle ? quietTicks + 1 : 0

  if (run.phase === 'waiting') {
    if (now >= Math.min(run.retryAt, run.deadline)) await advance($, run)
  } else if (isIdle) {
    // A turn's end went unheard (the module was reloaded): pick it up again.
    if (quietTicks >= 3) {
      await (run.phase === 'wrapping'
        ? finish($, run, 'time is up')
        : advance($, run))
    }
  } else if (run.phase === 'working' && now >= run.deadline && !isQueued) {
    // Time ran out inside a long pass: tell that pass, don't cut it off.
    await save($, { ...run, phase: 'wrapping' })
    void $.prompt.submit({ text: wrapPrompt(run), wait: false }).catch(() => {})
  } else {
    // Moves the countdown.
    $.ui.invalidate('ui.render')
  }
}

/** The session's level: the one seen last, else the one saved for the model. */
const currentEffort = async ($: EngineInterface): Promise<string> => {
  const { value } = await $.state.get(EFFORT)

  if (value) return value
  const settings = (await $.settings.read().catch(() => ({}))) as {
    effortLevel?: string
    modelSettings?: Record<string, { effortLevel?: string } | undefined>
  }
  const model = (await $.session.model()).replace(/\[.*$/, '')

  return settings.modelSettings?.[model]?.effortLevel ?? settings.effortLevel ?? 'medium'
}

/** Shows the menu: a level, 'persistent', CLASSIC, or null when dismissed. */
const pickEffort = async ($: EngineInterface): Promise<string | null> => {
  const at = (await load($)) === null ? await currentEffort($) : 'persistent'
  await $.state.set(MENU, at)
  const closed = await $.ui.open({
    id: PANE,
    title: 'Effort',
    focus: true,
    closeOnEscape: true,
    holdToasts: true,
    rows: 14,
    wait: true,
  })

  // Nowhere to draw it: Claude Code's own menu or usage text answers.
  if (!closed.isPlaced) return CLASSIC

  return typeof closed.value === 'string' ? closed.value : null
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'persistent',
      description: 'Keep improving the work in a loop until time runs out',
      argumentHint: '[time] [what to work on] | status | stop | resume',
      immediate: true,
    })
    $.clock.every(TICK, () => void tick($))

    return next(e)
  })

  on('command.run', { command: 'persistent' }, async ($, e) => ({
    text: await command($, e.args),
  }))

  // "/effort persistent 2h ..." is the same thing, as an effort level.
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    const hit = /^\s*persist[ea]nt\b(.*)$/is.exec(e.args)

    if (hit) return { text: await command($, hit[1] ?? '') }
    let level = e.args.trim().toLowerCase()

    if (level === '') {
      const picked = await pickEffort($)

      if (picked === null) return { text: 'Cancelled' }
      if (picked === CLASSIC) return next(e)
      if (picked === 'persistent') return { text: await command($, '') }
      level = picked
    }

    const result = await next({ ...e, args: level === '' ? e.args : level })

    if (level in LEVELS) {
      await $.state.set(EFFORT, level)

      // Another level replaces this one.
      if ((await load($)) !== null) {
        await save($, null)
        $.ui.log('Persistent mode is off.')
      }
    }

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    const isTyped = ['composer', 'bridge', 'sdk'].includes(e.origin.kind)

    if (!isTyped || e.command || e.isMeta) return next(e)
    const run = await load($)

    if (run === null) return next(e)

    if (run.phase === 'armed') {
      const now = await $.clock.now()
      await save($, {
        ...run,
        phase: 'working',
        goal: cut(e.text, 8000),
        startedAt: now,
        deadline: now + run.durationMs,
      })

      return next({ ...e, context: [...(e.context ?? []), ARMED_NOTE] })
    }

    await save($, { ...run, steers: [...run.steers, cut(e.text, 600)].slice(-10) })

    return next(e)
  })

  // The level itself: think harder than usual while the mode is on.
  on('turn.step', async function* ($, e, next) {
    const run = e.agentId === undefined ? await load($) : null
    const isOn = run !== null && run.phase !== 'armed' && run.phase !== 'paused'

    if (e.agentId === undefined && typeof e.effort === 'string') {
      await $.state.set(EFFORT, e.effort)
    }

    const isRaised = isOn && e.effort !== undefined && e.effort !== 'max'

    return yield* next(isRaised ? { ...e, effort: 'xhigh' } : e)
  })

  on('tool.call', async ($, e, next) => {
    toolCalls += 1

    // A question would sit there all night.
    if (e.tool === 'AskUserQuestion') {
      const run = await load($)

      if (run !== null && run.phase !== 'armed' && run.phase !== 'paused') {
        return {
          deny: 'Persistent mode is on and the user is away. Choose the sensible option yourself and mention the choice in your report.',
        }
      }
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId !== undefined) return result
    const run = await load($)

    if (run === null || run.phase === 'armed') return result

    if (run.phase === 'wrapping') {
      await finish($, run, e.isAborted ? 'stopped by you' : 'time is up')

      return result
    }

    if (e.isAborted) {
      await save($, { ...run, phase: 'paused' })

      return result
    }

    await $.state.set(LIVE, run.id)

    if (e.reason !== 'answer') {
      const failures = run.failures + 1
      const retryAt = await holdUntil($, failures)

      if (retryAt >= run.deadline) {
        await finish($, run, 'Claude could not be reached again before time ran out')
      } else {
        await save($, { ...run, phase: 'waiting', failures, retryAt })
      }

      return result
    }

    const line = tail(e.answer.trim().replace(/\s+/g, ' '), 400)
    const idlePasses = toolCalls === 0 ? run.idlePasses + 1 : 0
    const after: Run = {
      ...run,
      failures: 0,
      idlePasses,
      log: line === '' ? run.log : [...run.log, line].slice(-8),
    }

    // Passes that do nothing only burn usage: slow down, but stay on.
    if (idlePasses >= 3) {
      const now = await $.clock.now()
      const wait = Math.min(5 * MINUTE * (idlePasses - 2), MAX_WAIT)
      await save($, { ...after, phase: 'waiting', retryAt: now + wait })
    } else {
      await advance($, after)
    }

    return result
  })

  // All four arrows walk the list. Left to the engine, up and down scroll a pane
  // that is too short for its content instead.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const step = { up: -1, left: -1, down: 1, right: 1 }[e.key]

    if (step === undefined) return next(e)
    const names = [...Object.keys(LEVELS), CLASSIC]
    const at = names.indexOf((await $.state.get(MENU)).value ?? 'medium')
    const to = names[at + step]

    if (to !== undefined) {
      await $.state.set(MENU, to)
      void $.ui.focus({ requestId: PANE, key: to })
    }

    return {}
  })

  on('ui.focus', { requestId: PANE }, async ($, e, next) => {
    // The engine's own stop, the close mark, has no name.
    await $.state.set(MENU, e.element ?? '')

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const at = (await $.state.get(MENU)).value ?? 'medium'
    const close = (value: string) => () => $.ui.close({ id: PANE, value })

    return (
      <Box flexDirection="column">
        <Text bold>Effort</Text>
        <Text dimColor>Faster at the top, smarter further down</Text>
        <Box flexDirection="column" marginTop={1}>
          {Object.entries(LEVELS).map(([level, about]) => (
            <Box flexDirection="row">
              <Text color="claude">{level === at ? '❯ ' : '  '}</Text>
              <Box width={14}>
                <Button
                  key={level}
                  label={level === 'persistent' ? '∞ persistent' : level}
                  plain
                  {...(level === at ? { autoFocus: true as const } : {})}
                  onPress={close(level)}
                />
              </Box>
              <Text dimColor={level !== at}>{about}</Text>
            </Box>
          ))}
        </Box>
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>arrows to move · enter to pick · esc to cancel</Text>
          <Box flexDirection="row">
            <Text color="claude">{at === CLASSIC ? '❯ ' : '  '}</Text>
            <Button
              key={CLASSIC}
              hotkey="s"
              label="set it for this session only"
              plain
              dimColor
              onPress={close(CLASSIC)}
            />
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const run = await load($)

    if (run === null || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    const left = `${span(run.deadline - now)} left`
    const words = {
      armed: `${span(run.durationMs)}, starts with your next prompt`,
      working: `pass ${Math.max(1, run.pass)} · ${left}`,
      waiting: `next pass in ${span(run.retryAt - now)} · ${left}`,
      paused: `paused · ${left} · type to steer, or /persistent resume`,
      wrapping: 'time is up, wrapping up',
    }[run.phase]

    return (
      <Box>
        <Text color="claude">∞ persistent </Text>
        <Text dimColor>{words} </Text>
        <Button key="stop" label="Stop" onPress={() => save($, null)} />
      </Box>
    )
  })
}
