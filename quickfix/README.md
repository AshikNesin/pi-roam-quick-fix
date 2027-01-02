# Quick fix

Send a bug or an improvement from any app you own to your Pi, and get back a checked change.

There is one Quick fix on your Pi, and it holds every project you send from. A bug you send becomes a session in its
project. Its agent works in a git worktree of its own, on a branch
`quickfix/…`; when it is done, your check command runs. A pass makes the capture Ready, with the branch to look at.
Nothing is pushed until you press **Ship it**, or chose "Fix and ship" for that kind of capture. The agent uses the model
you chose in Pi Roam, so what you send and the code it reads go to that model's provider.

![Quick fix: the captures of two projects on one board, by what each waits for](./images/captures.png)

## Install

You need [Pi Roam](https://pi.dev/roam) 1.12 or newer. On the machine your Pi runs on, while it runs:

```sh
pi-roam plugin install git:github.com/AshikNesin/pi-roam-quick-fix
```

Or in Pi Roam: search for **Plugins**, press **Add plugin** and paste `git:github.com/AshikNesin/pi-roam-quick-fix`.

To update:

```sh
pi-roam plugin update git:github.com/AshikNesin/pi-roam-quick-fix
```

To remove it, the same with `remove`. What it stored stays.

## Set up a project

Quick fix is there once the plugin is installed: open it from its tile on Home. It is one of Pi's things, so it also
shows among them in Coding. Only an owner of the Pi can add or change a project: its commands run as the Pi does.

Under **Add a project**, pick one of your projects in Coding and press **Add**. The fixes are made in sessions of that
project, in the folder it starts its sessions in. Its row then shows three steps, and marks the first two as you do
them; with its first capture, they make way:

![Two projects in Quick fix, each with its three steps](./images/setup.png)

1. **Add the tag to your web app**, on every page. Visitors see nothing. [More on the tag](#in-your-web-app).
2. **Connect your browser.** Open your web app with `#quickfix` at the end of its address, press **Connect**, then
   **Approve** in Pi Roam. Once is enough for [all your projects](#several-projects).
3. **Send your first bug.** Press the **Quick fix** button in your web app, click what is wrong and say what you
   expected. The capture shows up in Quick fix, and your Pi starts on a fix.

Two things make the fixes good:

- a **check command**, such as `pnpm test`, in the project's **Settings**, in its row on the **Projects** tab: a fix is ready only once it
  passes. A worktree starts without what git ignores, so set a **setup command** too when the check needs dependencies
  (`pnpm install`).
- a model in the Coding project's session defaults: the agent uses it.

![A project's settings, open in its row](./images/settings.png)

A project of Coding that starts its sessions in no folder, or on another machine, asks for its **Repository folder**
there.

## What happens to a capture

Each kind (bug, improvement, note) has one action in the project's settings:

| Action | |
| --- | --- |
| Save it | kept in the list; **Fix** starts it |
| Plan first | the agent proposes; it changes the code once you press **Go ahead** |
| Fix it, I ship | fixed and checked, then waits for **Ship it** |
| Fix and ship | the same, then ships by itself within the limits below |

**Reply** goes to the same session whenever a plan, a question or a ready change waits for you, and after shipping when it
is still broken. While the agent works, write to it in its session.

## Ship

**Shipping** opens a pull request (needs the `gh` command, signed in), pushes the branch, or pushes to the base branch.
All three push to `origin` with the git sign-in of the machine your Pi runs on.

Before anything is pushed, the branch is put on top of what `origin` has now, and your check runs again there if that
changed anything. A conflict goes back to the agent, and the result waits for you again.

Without you in Pi Roam ("Fix and ship", or a device allowed to ship), a change ships only when

- a check command is set and passed,
- it is no larger than **Largest change shipped without you**, and holds no binary file,
- it touches none of the **Paths only you ship**: git's own path patterns, any letter case.

These bind this plugin's own shipping. An agent with a shell can do whatever your account on that machine can: for
"Fix and ship", run Pi where the git sign-in can't do more than you'd accept.

## In your web app

1. Add this tag to every page:

   ```html
   <script src="http://127.0.0.1:8799/x/io.nesin.quickfix/quickfix.js" data-app="…" async></script>
   ```

   Copy it from the project's row in Quick fix (**Tag**), which fills in `data-app` and your Pi's address.

   | Attribute | |
   | --- | --- |
   | `data-app` | which project of Quick fix this web app is; see [several projects](#several-projects) |
   | `data-pi` | where your Pi is, such as `https://fix.example.com`; needed only when the file comes from elsewhere |
   | `data-release` | the commit your app was built from; without it the app can't ask "Is it fixed?" |
   | `data-button="off"` | hides the button and leaves <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd> |

   That is a Pi on this computer. For an app that is online, set the [tunnel](#reach-it-from-outside) up first: the project's
   row then shows the tag with its address.

2. Open your app with `#quickfix` at the end of its address and [connect your browser](#connect-a-browser).
3. To read plans and answers there, set **Paired devices may** to "Also read answers and reply".

Your Pi serves the file, so it always fits your version, and every visitor's browser asks your Pi for it. While the Pi is off,
your app works as ever, without the sheet. To have the sheet there anyway, holding what you send until the Pi is back, or
to keep visitors away from your Pi, load it from [jsDelivr](https://www.jsdelivr.com), which serves this repository's newest:

```html
<script src="https://cdn.jsdelivr.net/gh/AshikNesin/pi-roam-quick-fix@latest/quickfix.js" data-pi="https://fix.example.com" data-app="…" async></script>
```

Or serve it yourself: download it from the project's **Tag** in Quick fix. Both need `data-pi`.

A strict content security policy needs your Pi's address in `script-src` (or `https://cdn.jsdelivr.net`) and in
`connect-src`, and `blob:` in `img-src` for image previews.

Visitors see nothing, and nothing is recorded for them. Your own browser sends the element you picked, the page's address
without its query, and recent errors and failed requests; each can be left out. What stands in form fields is never read,
but an element's text and errors go as they are. The token is kept in your browser's storage for that site: a script
injected into your app could read it.

An element's source file is found in development builds of Vue and of React up to 18, or from a `data-source` attribute.
React 19 no longer tells it; there you get the component's name.

## Several projects

Add each project you send from to Quick fix: each has its own repository folder, commands and settings, and its own
tag. `data-app` in the tag is the project's id in Quick fix, and says where what you send from that page goes. Their
captures are on one board, each with its project's name; the project filter above it narrows the board to one.

The board has a column for what waits for you (a plan to approve, a question, a fix ready to ship, a failure), one
for what an agent is at, one for what shipped and wants a look, and one for what you saved. Each card shows the one
thing to do next; **More** has the rest, with **Dismiss**.

A new project starts with the choices of one you have: what each kind of capture does, how it ships, what devices may
do and the tunnel. Its check command and its instructions are its own.

You connect a browser once, not once for each project. A connected browser or device is good for all of them:

- Two projects at one address (two you run on `localhost:3000` in turn, or `/shop` and `/admin` of one site)
  share the connection, and each page sends to its own project.
- A browser keeps its connection for each site, so a web app at another address asks once more: one press on **Approve**.
- **Unpair** ends a device for every project.
- What a device may do in a project is that project's **Paired devices may**.
- One tunnel is enough: a new project takes the **Tunnel host name** of one you have.

A tag without `data-app` still works: what it sends goes to the project the browser was connected on. An id from another
Pi, or of a project you removed, is refused: copy the tag again.

**Remove project** in a project's settings takes it out of Quick fix with its captures, and stops its agents. Its
branches, its worktrees and the project in Coding stay.

### Coming from 0.6.0

Up to 0.6.0 you made an app in each project. Those apps are projects of the one Quick fix now, with their settings,
captures and ids, so the tags in your web apps and your paired devices work as they are. The apps themselves are still
in your projects, and each opens the same Quick fix: delete them when you like, which removes nothing of it.

## Connect a browser

**The browser you use Pi Roam in.** Open your app with `#quickfix` at the end of its address and press **Connect**. Pi Roam
opens in a new tab and shows the project, the site and the browser. Press **Approve**: the tab closes and the sheet is ready. If
Pi Roam asks you to sign in first, the approval comes after it.

![The approval in Pi Roam: the app, the site, the browser and the device's name](./images/pairing.png)

**A phone, or a browser that isn't signed in to Pi Roam.** In Quick fix, press **Pair a device**, then **Make a one-time link**, and open the link on the
other device, or scan its QR code. It connects that browser at once, one time, within 10 minutes. The link opens at the
**Web app address**, which is kept from the first browser you approve; change it there or in the settings. Another device
also has to reach your Pi: while Pi Roam is open at `http://127.0.0.1` and no [tunnel](#reach-it-from-outside) is set, the
link works only on this computer and has no QR code.

![A one-time link with its QR code, and the same link for curl](./images/link.png)

- Only an owner of the Pi can approve or make a link. Opening an approval changes nothing.
- An approval is worth something only to the browser that asked, on the site you saw. If somebody else sent you the link,
  approving it gives them nothing. Still, approve only what you just asked for.
- A one-time link lets in whoever opens it first, so send it only to yourself. Until it is used, a newer one ends it.
- Through a [tunnel](#reach-it-from-outside) the approval opens at Pi Roam's own address: the first host name of its
  **Public address**, else `http://127.0.0.1`, which only the computer your Pi runs on can reach. Use a one-time link on
  other devices.
- A web app that is online reaches a Pi at `http://127.0.0.1` only where the browser allows it: Chrome asks to "access other
  apps and services on this device", and Safari refuses. With the tag from your Pi, Chrome asks every visitor, and no sheet
  shows until it is allowed. Serve `quickfix.js` from your app or the CDN with `data-pi`, and only a browser that connects
  is asked. A tunnel gives your Pi an https address, and nobody is asked.

## Send

`curl` and shortcuts send with a token. **Pair a device** shows the command that trades the one-time link for one,
`data.token` in the answer. It is shown once; the Pi keeps only its hash. With no **Web app address** you get the command
alone.

```sh
curl -H 'content-type: application/json' -d '{"link":"https://shop.example.com/#quickfix=…"}' \
  http://127.0.0.1:8799/x/io.nesin.quickfix/api/v1/connect
```

Then send, with that token in `QUICKFIX_TOKEN`:

```sh
curl -H "Authorization: Bearer $QUICKFIX_TOKEN" -F 'text=SAVE10 is not taken off the total' -F kind=issue -F image=@shot.png \
  http://127.0.0.1:8799/x/io.nesin.quickfix/api/v1/feedback
```

| Field | |
| --- | --- |
| `text` | what is wrong, up to 5,000 characters; required |
| `app` | the project's id, as `data-app` in its tag: the project this is for. Without it, the project the token's link was made for |
| `kind` | `issue`, `feature_request` or `other`: picks the action from the project's settings |
| `intent` | `save`, `plan`, `fix` or `ship`: the action for this one, over the settings. `ship` is `fix` unless devices may ship or the kind's action is "Fix and ship" |
| `image`, `images` | up to 5 PNG, JPEG or WebP of 10 MB each |
| `url`, `app_version`, `release`, `os_name`, `os_version`, `element`, `diagnostics` | context for the agent |
| `capture_id` | 8 to 64 of `A-Z a-z 0-9 _ -`, yours: a repeat with the same one is taken once |

A token is good for every project in Quick fix: name the one you mean with `app`.

The answer holds the capture's `id` in `data`. With the same token:

| Request | |
| --- | --- |
| `GET …/api/v1/feedback/<id>` | its state and branch |
| `GET …/api/v1/feedback?release=<commit>` | the device's 20 newest in the project `&app=<id>` names, else the one it was connected on; `live`: whether that commit holds the shipped change |
| `POST …/api/v1/feedback/<id>/reply` | JSON `{ "do": "reply", "text": "…" }`, or `do` as `approve`, `ship` or `confirm` |

What the agent said is in them, and replies are taken, only where **Paired devices may** allows it. What a command printed
stays on your Pi.

## Reach it from outside

Put your tunnel's host name in a project's **Tunnel host name**, and forward only this plugin's path. With cloudflared:

```yaml
ingress:
  - hostname: fix.example.com
    path: ^/x/io\.nesin\.quickfix/
    service: http://127.0.0.1:8799
  - service: http_status:404
```

Your Pi's port is in `pi-roam status` (8799 unless you changed it). The tunnel must pass the `Host` header on as it came,
as cloudflared does. Everything else of the Pi stays off the internet.

## iPhone Shortcut

1. New shortcut, **Show in Share Sheet**, receives **Images**.
2. **Convert Image** to **JPEG**: photos are HEIC, which isn't taken.
3. **Ask for Input**: Text, "What's wrong?".
4. **Get Contents of URL**: `https://fix.example.com/x/io.nesin.quickfix/api/v1/feedback`, method **POST**, header
   `Authorization` = `Bearer <token>`, request body **Form**: `text` = Provided Input, `kind` = `issue`, and a **File**
   field `image` = Converted Image.
5. **Show Notification** with the result.

Get the token [with `curl`](#send) first. It stands in the shortcut: don't share it. **Unpair** in Quick fix ends it at once.

## Limits

- Repositories and commands are on the device the Pi runs on.
- Two agents work at once, at most 20 captures start in 24 hours; the rest wait. A project takes 200 a day.
- A failed check, or a commit your hooks refuse, sends the agent back twice, then the capture needs you. So does an
  agent still at work after two hours.
- With no check command a change is Ready unchecked, and says so.
- A fix starts from `origin`'s newer state of its base branch when yours is only behind. With commits of your own that
  `origin` lacks it starts from yours, and ships once you pushed them.
- The text you send reaches the agent as a description, marked as data. It is still text an agent reads: pair only
  devices you trust, and never ship a token inside a public app.
- Worktrees are in `~/.quickfix`. **Dismiss** and **It works** remove a capture's worktree unless it holds uncommitted work, and keep
  its branch. **Fix again** makes a new one and leaves the earlier. Removing a
  project stops its agents and leaves the worktrees.

## Develop

Install from a folder instead, and load your edits with `pi-roam apply`:

```sh
git clone https://github.com/AshikNesin/pi-roam-quick-fix
cd pi-roam-quick-fix
pi-roam plugin install "$PWD"
```

After a change to `widget.ts`, `npm run sheet` writes `quickfix.js` anew. The CDN serves it from `main` within about 12
hours. Once the repository has version tags, `@latest` is the newest tag instead, so tag every release from then on.

The checks:

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` tests the pages and the sheet. It needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).
