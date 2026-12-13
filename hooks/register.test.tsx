import { expect, mock, test } from 'claude-code/testing'

import { parseArgs, span } from './text'

const HOUR = 3_600_000

const world = (on: any, turns = 1, answer?: string) => {
  const seen = { prompts: [] as string[], asked: 0, logs: [] as string[], limits: [] as unknown[] }
  const clock = mock.clock(on, { now: 1000 })
  on('command.register', () => ({ value: { command: 'persistent' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.turns', () => ({ value: turns }))
  on('session.info', () => ({ value: { state: { status: 'busy' } } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: seen.limits } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', (_: any, e: any) => { seen.logs.push(e.text); return { value: undefined } })
  on('command.run', (_: any, e: any) => ({ text: `core ${e.args}` }))
  let hidden = ''
  on('session.append', (_: any, e: any, next: any) => { if (e.origin?.kind === 'plugin') hidden = e.message.content[0].text; return next(e) })
  on('prompt.submit', (_: any, e: any) => { seen.prompts.push(`${e.text}\n${hidden}`); hidden = ''; return { text: e.text } })
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', (_: any, e: any) => {
    if (e.tool !== 'AskUserQuestion') return { result: {} }
    seen.asked += 1
    if (answer === undefined) return { deny: 'dismissed' }
    return { result: { questions: e.questions, answers: { [e.questions[0].question]: answer } } }
  })

  return { seen, clock }
}

const end = (over = {}) => ({
  answer: 'Did a thing.', durationMs: 5, isAborted: false, turnId: 't', reason: 'answer', ...over,
}) as any
const work = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' })

test('reads times', () => {
  expect(parseArgs('2h make it real')).toEqual({ ms: 2 * HOUR, goal: 'make it real' })
  expect(parseArgs('for 1h30m')).toEqual({ ms: 1.5 * HOUR, goal: '' })
  expect(parseArgs('8 hours, fix it')).toEqual({ ms: 8 * HOUR, goal: 'fix it' })
  expect(parseArgs('3')).toEqual({ ms: 3 * HOUR, goal: '' })
  expect(parseArgs('2 more levels')).toEqual({ ms: null, goal: '2 more levels' })
  expect(parseArgs('2 monsters')).toEqual({ ms: null, goal: '2 monsters' })
  expect(parseArgs('')).toEqual({ ms: null, goal: '' })
  expect(span(1.5 * HOUR)).toBe('1h 30m')
})

test('loops until the time is up, then wraps up and ends', async ($, on) => {
  const { seen, clock } = world(on)
  await $.command.run({ command: 'persistent', args: '1h better graphics' } as any)
  await clock.advance(200)
  expect(seen.asked).toBe(0)
  expect(seen.prompts.length).toBe(1)
  expect(seen.prompts[0]).toMatch(/pass 1[\s\S]*better graphics[\s\S]*FINISH IT/)
  await work($)
  await $.turn.complete(end())
  await clock.advance(200)
  expect(seen.prompts[1]).toMatch(/pass 2[\s\S]*Did a thing[\s\S]*USE IT/)
  await clock.advance(HOUR)
  await $.turn.complete(end())
  await clock.advance(200)
  expect(seen.prompts[2]).toMatch(/time is up/)
  await $.turn.complete(end())
  await clock.advance(200)
  expect(seen.prompts.length).toBe(3)
  expect(seen.logs.join()).toMatch(/time is up/)
})

test('not choosing a time means a day; a choice is used', async ($, on) => {
  const { seen } = world(on)
  const r = await $.command.run({ command: 'persistent', args: '' } as any)
  expect(seen.asked).toBe(1)
  expect(r.text).toMatch(/24h/)
})

test('the chosen time is used', async ($, on) => {
  world(on, 1, '2 hours')
  const r = await $.command.run({ command: 'persistent', args: '' } as any)
  expect(r.text).toMatch(/for 2h/)
})

test('/effort persistent starts it, other levels pass through', async ($, on) => {
  world(on)
  expect((await $.command.run({ command: 'effort', args: 'high' } as any)).text).toBe('core high')
  expect((await $.command.run({ command: 'effort', args: 'persistent 2h x' } as any)).text).toMatch(/on for 2h/)
})

test('Esc pauses, stop stops, subagents are ignored', async ($, on) => {
  const { seen, clock } = world(on)
  await $.command.run({ command: 'persistent', args: '1h x' } as any)
  await clock.advance(200)
  await $.turn.complete(end({ agentId: 'a1' }))
  await $.turn.complete(end({ isAborted: true, reason: 'aborted' }))
  await clock.advance(200)
  expect(seen.prompts.length).toBe(1)
  await $.command.run({ command: 'persistent', args: 'resume' } as any)
  await clock.advance(200)
  expect(seen.prompts.length).toBe(2)
  await $.command.run({ command: 'persistent', args: 'stop' } as any)
  await $.turn.complete(end())
  await clock.advance(200)
  expect(seen.prompts.length).toBe(2)
})

test('an error waits for the usage limit to reset, then goes on', async ($, on) => {
  const { seen, clock } = world(on)
  seen.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: new Date(HOUR).toISOString() }]
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'persistent', args: '5h x' } as any)
  await clock.advance(200)
  await $.turn.complete(end({ reason: 'error', answer: '' }))
  await clock.advance(HOUR / 2)
  expect(seen.prompts.length).toBe(1)
  await clock.advance(HOUR / 2 + 120_000)
  expect(seen.prompts.length).toBe(2)
})

test('the model cannot stop to ask while it runs', async ($, on) => {
  const { seen } = world(on)
  await $.command.run({ command: 'persistent', args: '1h x' } as any)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Red?', header: 'c', multiSelect: false, options: [] }] } as any)
  expect(seen.asked).toBe(0)
})

test('the /effort menu: levels go to the engine, persistent starts the mode', async ($, on) => {
  const { seen } = world(on)
  let value: string | undefined
  on('session.model', () => ({ value: 'claude-opus-5-5[1m]' }))
  on('settings.read', () => ({ value: { modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } } } }))
  on('ui.open', () => ({ value: { isPlaced: true, origin: { kind: 'person' }, ...(value ? { value } : {}) } }))
  const run = () => $.command.run({ command: 'effort', args: '' } as any)

  expect((await run()).text).toBe('Cancelled')
  value = 'max'
  expect((await run()).text).toBe('core max')
  value = 'classic'
  expect((await run()).text).toBe('core ')
  value = 'persistent'
  expect((await run()).text).toMatch(/Persistent mode is on for 24h/)
  expect(seen.asked).toBe(1)
  // Picking a plain level while it is on turns it off.
  value = 'low'
  expect((await run()).text).toBe('core low')
  expect(seen.logs.join()).toMatch(/Persistent mode is off/)
})

test('the menu draws every level on every surface', async ($) => {
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'persistent', component: 'Pane', requestId: 'effort', surface,
      props: { title: 'Effort', isFocused: true, bodyColumns: 100, placement: 'inline', scroll: { offset: 0, bodyRows: 7 }, view: {} },
    } as any)
    for (const key of ['low', 'medium', 'high', 'xhigh', 'max', 'persistent', 'classic']) {
      expect(await ui.find({ key } as any)).toBeDefined()
    }
    await ui.unmount()
  }
})
