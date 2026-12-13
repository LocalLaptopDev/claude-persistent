# Persistent mode for Claude Code

Claude keeps improving its own work in a loop until the time you gave it runs
out, so you don't have to keep typing "add this", "make it more real" or "this
isn't finished".

    /persistent                          asks how long (Esc = all day, 24 hours)
    /persistent 2h make the game prettier
    /persistent 90m                      improves what this chat is about
    /effort                              the effort menu, with ∞ persistent at the end
    /effort persistent 2h                the same thing, typed
    /persistent status | stop | resume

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

A long run uses a lot of your plan's usage. The computer has to stay awake.

## Install

In a Claude Code terminal session:

    /plugin install persistent --marketplace jacobwhitinger89-source/claude-persistent

Answer `y` to add the marketplace, then press Enter for the user scope. Or from
a shell:

    claude plugin install persistent --marketplace jacobwhitinger89-source/claude-persistent

That is all: `/effort` then lists **∞ persistent**, in every session.

It replaces the menu a bare `/effort` opens, because Claude Code's own slider
can't take extra entries. Made and tested on Claude Code 2.1.346.

## Developing

Clone it, run `claude plugin marketplace add <folder>` and install from there.
After an edit: `/reload-plugins`. Tests: `claude plugin test .`
