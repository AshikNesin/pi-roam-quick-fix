## [0.6.0]

### Added

- A new app's page shows four steps, and marks each as you go: say where the code is, add the tag to your web app,
  connect your browser, send your first bug. The repository folder is typed right there.

### Changed

- **Pair a device** is folded away until you want it: press it, then **Make a one-time link**.
- The text under the tag is one sentence.

## [0.5.0]

### Added

- Several apps on one Pi: the tag on an app's page now carries `data-app`, which names that app. What you send from a
  page goes to the app its tag names, also when two apps are at one address (two projects you run on `localhost:3000`,
  or two paths of one site).
- A browser or device is connected once, for every app on your Pi. It shows on each app's page, and **Unpair** there ends
  it for all of them. What it may do in an app is that app's **Paired devices may**.
- With `data-app`, the approval in Pi Roam shows that app and offers no other.
- `app` as a field for `curl` and shortcuts: the app a capture is for.

- A new app's page shows four steps, and marks each as you go: say where the code is, add the tag to your web app,
  connect your browser, send your first bug. The repository folder is typed right there.

### Changed

- **Pair a device** is folded away until you want it: press it, then **Make a one-time link**.
- The text under the tag is one sentence.
- A device reads back only the captures of the app it asks for.

A tag without `data-app` sends to the app the browser was connected on. Devices paired before are good for every app
now. Both the plugin and `quickfix.js` have to be 0.5.0.

## [0.4.0]

### Added

- Connect a browser from your web app: press **Connect** there and **Approve** in Pi Roam. Nothing is typed or copied.
- **Pair a device** makes a one-time link with a QR code, for a phone or a browser that isn't signed in to Pi Roam.
  While your Pi is only at `http://127.0.0.1`, it says so and shows no QR code.
- The app's **Web app address**, where those links open. It is kept from the first browser you approve.

### Fixed

- Errors sent from Safari and Firefox say what went wrong, not only where.

### Removed

- Typed pairing codes, and `api/v1/pair`. `curl` gets its token from `api/v1/connect` with a one-time link.

Paired browsers and tokens stay paired. If your app serves its own copy of `quickfix.js`, or loads it from the CDN, a new
browser connects only once both that file and the plugin are 0.4.0. There is no way back to 0.3.0 with the same data.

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
