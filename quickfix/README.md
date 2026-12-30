# Quick fix

Send a bug or an improvement from any app you own to your Pi, and get back a checked change.

A bug you send becomes a session in the app's project. Its agent works in a git worktree of its own, on a branch
`quickfix/…`; when it is done, your check command runs. A pass makes the capture Ready, with the branch to look at and
ship. Nothing is pushed or merged.

![An app's captures: saved, needing an answer, and ready with its branch](./images/captures.png)

## Install

Pi Roam 1.12 or newer. On the machine your Pi runs on:

```sh
pi-roam plugin install /path/to/pi-roam-quick-fix
```

## Set up an app

Only an owner of the Pi can add or change an app: its commands run as the Pi does.

1. In the project of your app, add an **App**.
2. In its settings, name the **repository folder** and the **check command**. A worktree starts without what git
   ignores, so set a **setup command** too when the check needs dependencies (`pnpm install`).

   ![An app's settings](./images/settings.png)

3. The project's session defaults need a model.
4. On the app's page, give the device a name and press **Pair a device**. The code works once, for 10 minutes.

   ![A pairing code below the paired devices](./images/pairing.png)

## Send

Trade the code for a token. It is shown once; the Pi keeps only its hash.

```sh
curl -H 'content-type: application/json' -d '{"code":"ABCDE-FGHJK"}' \
  http://127.0.0.1:8799/x/io.nesin.quickfix/api/v1/pair
```

Then send, with that token in `QUICKFIX_TOKEN`:

```sh
curl -H "Authorization: Bearer $QUICKFIX_TOKEN" -F 'text=Prices have no comma' -F kind=issue -F image=@shot.png \
  http://127.0.0.1:8799/x/io.nesin.quickfix/api/v1/feedback
```

| Field | |
| --- | --- |
| `text` | what is wrong, up to 5,000 characters; required |
| `kind` | `issue`, `feature_request` or `other`: picks the action from the app's settings |
| `intent` | `save` or `fix`: the action for this one, over the settings |
| `image`, `images` | up to 5 PNG, JPEG or WebP of 10 MB each |
| `url`, `app_version`, `release`, `os_name`, `os_version`, `element`, `diagnostics` | context for the agent |
| `capture_id` | 8 to 64 of `A-Z a-z 0-9 _ -`, yours: a repeat with the same one is taken once |

The answer holds the capture's `id`; `GET …/api/v1/feedback/<id>` with the same token answers its state and
branch. What the agent said and what a check printed stay on your Pi.

## Reach it from outside

Put your tunnel's host name in the app's **Tunnel host name**, and forward only this plugin's path. With cloudflared:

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

The token stands in the shortcut: don't share it. **Unpair** on the app's page ends it at once.

## Limits

- Repositories and commands are on the device the Pi runs on.
- Two agents work at once, at most 20 captures start in 24 hours; the rest wait. An app takes 200 a day.
- A failed check, or a commit your hooks refuse, sends the agent back twice, then the capture needs you. So does an
  agent still at work after two hours.
- With no check command a change is Ready unchecked, and says so.
- Fixes start from the branch as it is on this device: nothing is fetched first.
- The text you send reaches the agent as a description, marked as data. It is still text an agent reads: pair only
  devices you trust, and never ship a token inside a public app.
- Worktrees are in `~/.quickfix`. **Dismiss** removes a capture's worktree unless it holds uncommitted work, and keeps
  its branch. **Fix again** makes a new one and leaves the earlier. Deleting the app
  stops its agents and leaves the worktrees.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).
