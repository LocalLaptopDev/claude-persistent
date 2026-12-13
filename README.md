# ∞ Persistent mode for Claude Code

Claude keeps improving its own work in a loop until the time you gave it runs
out, so you don't have to keep typing "add this", "make it more real" or "this
isn't finished". It shows up in the `/effort` menu, after `max`.

Unofficial: not made by or connected to Anthropic or OpenAI. The idea comes from
the "persistent" option people spotted in leaked ChatGPT code. What that will do
isn't known yet, so this is one take on it, not a copy.

## Setup

**1. Get Claude Code**, if you don't have it, and sign in by running `claude`.
[Install guide](https://code.claude.com/docs/en/setup). If you already have it,
update it:

    claude update

This was made and tested on version 2.1.346.

**2. Install persistent mode.** In your normal terminal, run:

    claude plugin install persistent --marketplace jacobwhitinger89-source/claude-persistent

Or inside Claude Code, where you answer `y` and then press Enter:

    /plugin install persistent --marketplace jacobwhitinger89-source/claude-persistent

**3. Open a new Claude Code session** in your project folder:

    cd my-project
    claude

In a session that was already open, type `/reload-plugins` instead.

**4. Turn it on.** Type `/effort`, move down to **∞ persistent**, press Enter and
choose how long it should work.

**5. Say what you want.** Type your request as usual. The clock starts, and a
bar above the prompt shows the pass, the time left and a Stop button.

### Before a long run

- **Start with an hour.** It uses a lot of your plan's usage. If you hit a limit
  it waits for the reset, so a whole day on a small plan is mostly waiting.
- **Keep the computer awake** and plugged in. It stops while the computer sleeps.
- **Permissions.** Claude Code still asks before it runs things, and a question
  nobody answers holds up the run. Before you walk away, press Shift+Tab to pick
  a mode that asks less, and only in a folder you're fine with Claude changing.
- **Use git** or keep a copy, so you can go back if you don't like a change.

## Commands

    /effort                              the effort menu, with ∞ persistent at the end
    /persistent                          asks how long (Esc = all day, 24 hours)
    /persistent 2h make the game prettier
    /persistent 90m                      improves what this chat is about
    /effort persistent 2h                the same thing, typed
    /persistent status                   pass, time left and what each pass did
    /persistent stop
    /persistent resume                   after Esc, or to skip a wait

## How it works

In a new chat with no task given, it waits for your next prompt and starts the
clock there. Times: `30m`, `2h`, `1h30m`, `1d`; a number alone is hours.

- Each pass looks from a different side: finish it, use it, add detail, add
  what is missing, break it, raise the bar.
- While it is on, requests go out at `xhigh` effort (or `max` if you set that).
- Picking another effort level turns it off.
- In the `/effort` menu, `s` opens Claude Code's own slider, which can set a
  level for this session only.
- Type at any time to steer it; what you say is repeated to every later pass.
- Esc pauses it. Your next message, or `/persistent resume`, starts it again.
- If a usage limit or an error stops a turn, it waits and tries again.
- When time is up it runs one last pass that checks the work and reports.
- Claude can't stop to ask you questions while it is on, and is told not to
  publish, push, delete or spend unless you asked for that.

It replaces the menu a bare `/effort` opens, because Claude Code's own slider
can't take extra entries.

## Update, turn off, remove

    claude plugin marketplace update persistent-mode
    claude plugin update persistent@persistent-mode
    claude plugin disable persistent@persistent-mode
    claude plugin uninstall persistent@persistent-mode

## If something is wrong

- **∞ persistent isn't in `/effort`:** start a new session, then check that
  `claude plugin list` shows `persistent` as enabled. Run `claude update` if your
  version is older than the one above.
- **It sits there doing nothing:** look at the bar above the prompt. It says if
  it is paused or waiting, and `/persistent resume` continues it.
- Anything else: open an issue on this repository.

## Developing

Clone it, run `claude plugin marketplace add <folder>` and install from there.
After an edit: `/reload-plugins`. Tests: `claude plugin test .`
