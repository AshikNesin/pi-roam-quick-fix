# Quick fix for Pi Roam

Send a bug or an improvement from any app you own to your [Pi](https://pi.dev/roam), and get back a checked change: a
branch that passes your check command, ready for you to ship.

![The captures of an app: an improvement saved, a bug whose agent asks a question, and a bug fixed on a branch](./quickfix/images/captures.png)

The same list on a phone:

<img src="./quickfix/images/phone.png" width="300" alt="The captures on a phone">

## Install

```sh
git clone https://github.com/AshikNesin/pi-roam-quick-fix
pi-roam plugin install "$PWD/pi-roam-quick-fix"
```

Setting up an app, sending with `curl` or an iPhone Shortcut, the tunnel and the limits:
[quickfix/README.md](./quickfix/README.md).

This is the first step: saving captures and "Fix, I ship". Planning improvements and shipping by itself aren't built.
It is tested on a real Pi Roam 1.12.0 server with a scripted model.

MIT licensed.
