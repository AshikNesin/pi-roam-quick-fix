## [0.3.0]

### Added

- One tag puts the sheet in a web app: your Pi serves `quickfix.js` to it. The same file is at the repository's root for a
  CDN, and serving your own copy still works.

### Changed

- `data-pi` is needed only when the file doesn't come from your Pi.

## [0.2.0]

### Added

- `quickfix.js`, a sheet for web apps: point at an element, send it with the page's recent errors, follow and answer
  the agent. What you send while the Pi is away waits in the browser.
- "Plan first": the agent proposes, and changes nothing until you go ahead. New apps plan improvements.
- Replies to the agent, from the app's page or a paired device, in the capture's own session.
- Shipping: a pull request, a push of the branch or a push to the base branch, always on top of the remote's newest
  state and checked there. "Fix and ship" does it by itself within your limits.
- "Is it fixed?" in the app once it runs a release that holds the change.
- A setting for what paired devices may do: send only, talk, or also ship small changes.

### Changed

- A fix starts from the remote's newer state of its base branch when the branch here is only behind.

Apps, devices and captures of 0.1.0 are kept, and devices may do what they could before. There is no way back to 0.1.0
with the same data.

## [0.1.0]

### Added

- Apps with paired devices, a feedback address for them, and a list of what they sent.
- "Fix, I ship": an agent in a worktree of its own, then your check command, before a change is ready.
