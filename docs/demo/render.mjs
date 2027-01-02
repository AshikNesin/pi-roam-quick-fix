// Draws the demo video frame by frame from stage.html, and writes docs/demo.mp4 and docs/demo.webp.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const FPS = 60;
const SECONDS = 42.4;
const [mode, ...times] = process.argv.slice(2);

const run = (args, feed) =>
	new Promise((resolve, reject) => {
		const ffmpeg = spawn("ffmpeg", ["-v", "error", "-y", ...args], {
			stdio: [feed ? "pipe" : "ignore", "inherit", "inherit"],
		});
		ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`))));
		feed?.(ffmpeg.stdin);
	});

const executablePath = process.env.CHROMIUM_BIN;
const browser = await chromium.launch({
	args: ["--force-color-profile=srgb"],
	...(executablePath === undefined ? { channel: "chrome" } : { executablePath }),
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on("pageerror", (error) => console.error(error.message));
await page.goto(`file://${here("./stage.html")}`);
await page.evaluate(() => window.ready);

if (mode === "stills") {
	// Single frames, to look at a change before the whole video is drawn: node render.mjs stills 3.2 14.5
	for (const t of times) {
		await page.evaluate((at) => window.render(at), Number(t));
		await page.screenshot({ path: here(`./out/still-${t}.png`) });
	}
	await browser.close();
} else {
	const silent = here("./out/silent.mp4");
	const encode = ["-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p"];
	await run(
		["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", ...encode, silent],
		async (stdin) => {
			for (let n = 0; n < Math.round(SECONDS * FPS); n++) {
				await page.evaluate((at) => window.render(at), n / FPS);
				const frame = await page.screenshot({ type: "jpeg", quality: 97 });
				if (!stdin.write(frame)) await new Promise((resolve) => stdin.once("drain", resolve));
			}
			stdin.end();
			await browser.close();
		},
	);
	const copy = ["-c", "copy", "-shortest", "-movflags", "+faststart"];
	await run(["-i", silent, "-i", here("./music.m4a"), "-map", "0:v", "-map", "1:a", ...copy, here("../demo.mp4")]);
	const small = ["-vf", "fps=20,scale=1100:-2:flags=lanczos", "-c:v", "libwebp_anim", "-lossless", "0"];
	await run([
		"-i",
		silent,
		...small,
		"-q:v",
		"62",
		"-compression_level",
		"6",
		"-loop",
		"0",
		"-an",
		here("../demo.webp"),
	]);
}
