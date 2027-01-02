# Quick fix for Pi Roam

Send a bug or an improvement from any app you own to your [Pi](https://pi.dev/roam), and get back a checked change: a
branch that passes your check command, shipped when you say so.

[![Demo: a project is added to Quick fix and a browser is connected to Pi Roam with one approval; the total of a cart that ignores its discount code is then picked, fixed on a branch with a test, checked, shipped and confirmed](./docs/demo.webp)](./docs/demo.mp4)

The real sheet and the real Pi Roam pages, on a sample shop with a scripted model; waits are cut, and the diff
is the commit it shipped. Click it for the sharper
[video](./docs/demo.mp4), with music. [How it is made](./docs/demo/README.md).

Point at what is wrong in your own web app:

![A web shop with the Quick fix sheet open: the picked total and what is wrong with it](./quickfix/images/sheet.png)

Then follow, answer and ship it there or in Pi Roam:

![Quick fix in Pi Roam: the captures of two projects on one board, by what each waits for](./quickfix/images/captures.png)

The same list on a phone:

<img src="./quickfix/images/phone.png" width="300" alt="The captures on a phone">

## Install

You need [Pi Roam](https://pi.dev/roam) 1.12 or newer. On macOS and Linux:

```sh
curl -fsSL https://pi.dev/roam/install.sh | sh
```

Start it with `pi-roam`, open the link it prints and pick a model provider. Then add Quick fix:

```sh
pi-roam plugin install git:github.com/AshikNesin/pi-roam-quick-fix
```

Or without a terminal, such as with the macOS app: search for **Plugins** in Pi Roam, press **Add plugin** and paste
`git:github.com/AshikNesin/pi-roam-quick-fix`.

## Set up

There is one Quick fix on your Pi, for all your projects, and it is there once the plugin is installed.

1. Open **Quick fix** from Home.
2. Under **Add a project**, pick one of your projects in Coding and press **Add**. Where its code is comes with the
   project.
3. Follow the three steps in its row: add the tag to your web app, connect your browser, send your first bug.

![Two projects in Quick fix, each with its three steps](./quickfix/images/setup.png)

Do step 2 again for each further project: each has its own tag, its own check command and its own settings, and all
their captures show in one list.

The tag looks like this, with your Pi's address and the project filled in:

```html
<script src="http://127.0.0.1:8799/x/io.nesin.quickfix/quickfix.js" data-app="…" async></script>
```

Visitors see nothing: only a browser you connected does. With [several projects](./quickfix/README.md#several-projects),
each has its own tag, and a browser you connected once works for all of them. For an app that is online, set up a
[tunnel](./quickfix/README.md#reach-it-from-outside) first, or Chrome asks every visitor for access to their device.

## Connect your browser

1. Open your app with `#quickfix` at the end of its address and press **Connect**.
2. Pi Roam opens and shows which site and browser ask. Press **Approve**.

There is no code to type, and that browser stays connected.

![The approval in Pi Roam: the app, the site, the browser and the device's name](./quickfix/images/pairing.png)

For a phone, press **Pair a device** in Quick fix in Pi Roam, then **Make a one-time link**, and scan the QR code. The link works once, within 10
minutes, and the phone has to reach your Pi, such as through the tunnel.
[More on connecting](./quickfix/README.md#connect-a-browser).

## More

Projects and their settings, the sheet for web apps, sending with `curl` or an iPhone Shortcut, shipping, the tunnel and the
limits:
[quickfix/README.md](./quickfix/README.md).

It is tested on a real Pi Roam 1.12.0 server with a scripted model. Native mobile SDKs, reports from strangers and
FeedbackBee as a source aren't built.

MIT licensed.
