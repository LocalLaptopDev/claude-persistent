/**
 * armed: on, waiting for the first prompt. working: passes are running.
 * waiting: holding off until `retryAt`. paused: the person pressed Esc.
 * wrapping: time is up, the last pass is running.
 */
export type Phase = 'armed' | 'working' | 'waiting' | 'paused' | 'wrapping'

export type Run = {
  id: string
  sessionId: string
  phase: Phase
  /** What to work on; '' means "whatever this conversation is about". */
  goal: string
  durationMs: number
  startedAt: number
  deadline: number
  pass: number
  retryAt: number
  failures: number
  idlePasses: number
  /** Things the person typed during the run. */
  steers: string[]
  /** The end of each pass's answer, newest last. */
  log: string[]
}

declare module 'claude-code' {
  interface PluginState {
    persistent: {
      run: Run | null
      /** The run this process owns; gone after a restart, unlike `run`. */
      live: string
      /** The effort last seen in use or picked; '' before either. */
      effort: string
      /** The entry of the /effort menu the arrows are on. */
      menu: string
    }
  }
}
