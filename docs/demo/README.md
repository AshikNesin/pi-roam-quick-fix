# The demo video

`docs/demo.mp4` and `docs/demo.webp` are made from the real pages, so they can be made again when the pages change:

```sh
npm run demo
```

It needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself), `ffmpeg` and `openssl`, and port 443
on this computer for the sample shop. It takes about a quarter of an hour.

1. `quickfix/test/demo.film.ts` runs a Pi Roam with a scripted model and a sample shop, goes through the story in a
   browser, and keeps one picture of each state in `out/`, with where its buttons are.
2. `stage.html` draws a frame of the video from those pictures: the window, where the camera looks, the pointer and the
   captions. What happens when is the lists at the top of its script.
3. `render.mjs` draws every frame and adds `music.m4a`.

To look at a change before drawing all of it, draw single frames by their second:

```sh
node docs/demo/render.mjs stills 4.6 16
```

The captions are set in Hanken Grotesk, which comes with its licence.
