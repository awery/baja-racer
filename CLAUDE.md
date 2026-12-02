# Baja Dust

A Baja-style desert racing game for the browser: one trophy truck, four time-trial circuits (one of them half tarmac), a
long point-to-point stage, a hill climb and a free-drive Proving Ground. Three.js r187 (vendored), plain ES modules, no build step.
`README.md` describes the game, its controls and its files.

## Project rules

- Do not use paid external services.
- Keep it buildless: no bundler, no npm dependencies at run time.
- Third-party assets must be free to use (so far all CC0). Show candidates before integrating them.
- Budget rendering for integrated graphics. Driving and look keys are read by position, so they must
  work on any keyboard layout.

## Working here

Project skills in `.claude/skills/`:

- **run-game**: start it, screenshot it, drive it headlessly.
- **verify-game**: the checks to run before committing, and their reference values.
- **extend-game**: where features plug in, and the invariants (Mesa Loop's terrain may change only slightly, its road not at all).
- **prop-pipeline**: turning scanned models into game props with Blender.

Before committing: `node tools/dev/check.mjs`, and for anything visible a screenshot with
`node tools/dev/shot.mjs`. When reporting, say which checks ran and that nobody has hand-driven
the result; sound can only be analysed, not heard.
