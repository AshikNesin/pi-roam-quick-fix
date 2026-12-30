// The sheet for web apps: a tag loads `quickfix.js` from the Pi, or the same file from the repository's root through a CDN
// (`npm run sheet` writes it) or from the app itself, which are there while the Pi is not. Point at what is wrong, say it, follow what the agent makes of it.
// It does nothing for a visitor: only a browser paired with this app (`#quickfix` in the address asks for the code)
// draws or records anything. `sheet` is sent as its own source, so it uses nothing from outside itself.
import type { Action, CaptureKind, CaptureState, Devices } from "./contract.ts";

function sheet(): void {
	type Kind = CaptureKind;
	/** A capture as the Pi answers it, or one that waits here. */
	type Capture = {
		readonly id: string;
		readonly text: string;
		readonly at: number;
		readonly state: CaptureState | "waiting" | "refused";
		readonly message?: string;
		readonly size?: string;
		readonly branch?: string | null;
		readonly link?: string | null;
		readonly live?: boolean;
	};
	type Recent = { devices: Devices; usually: Record<Kind, Action>; captures: Capture[] };
	type Waiting = { id: string; at: number; fields: Record<string, string>; images: Blob[]; refused?: string };
	type Picked = { selector: string; text: string; source?: string; component?: string };

	const script = document.currentScript as HTMLScriptElement | null;
	const global = window as unknown as { quickfixLoaded?: boolean };
	if (script === null || global.quickfixLoaded) return;
	// Without `data-pi`: the Pi this came from, else one on this computer, where Pi Roam listens by default.
	const fromPi = script.src.includes("/x/io.nesin.quickfix/");
	const pi = script.dataset.pi || (fromPi ? new URL(script.src).origin : "http://127.0.0.1:8799");
	global.quickfixLoaded = true;
	const api = new URL("/x/io.nesin.quickfix/api/v1/", pi).href;
	const release = script.dataset.release ?? "";
	const pill = script.dataset.button !== "off";
	const TOKEN = `quickfix ${api}`;
	const HASH = "#quickfix";
	const STATES: Record<Capture["state"], string> = {
		waiting: "Waiting for your Pi",
		refused: "Not taken",
		saved: "Saved",
		queued: "Queued",
		working: "Working",
		plan: "Plan to approve",
		needs_you: "Needs you",
		ready: "Ready",
		shipping: "Shipping",
		shipped: "Shipped",
		confirmed: "Confirmed",
		failed: "Failed",
		dismissed: "Dismissed",
	};
	const KINDS: [Kind, string][] = [
		["issue", "Bug"],
		["feature_request", "Improve"],
		["other", "Note"],
	];
	const ACTIONS: [Action, string][] = [
		["save", "Save for later"],
		["plan", "Plan first"],
		["fix", "Fix, I ship"],
		["ship", "Fix and ship"],
	];

	let token = stored();
	let view: "closed" | "pair" | "pick" | "form" | "list" | "thread" = "closed";
	let recent: Recent | undefined;
	let waiting: Waiting[] = [];
	let reachable = true;
	let open = "";
	let problem = "";
	let busy = false;
	/** What is typed: a redraw keeps it. */
	let reply = "";
	let draft = blank();
	const errors: { level: string; text: string }[] = [];
	const failed: string[] = [];

	function blank() {
		return {
			text: "",
			kind: "issue" as Kind,
			action: "" as Action | "",
			picked: undefined as Picked | undefined,
			images: [] as Blob[],
			page: true,
			errors: true,
		};
	}

	function stored(): string {
		try {
			return localStorage.getItem(TOKEN) ?? "";
		} catch {
			return "";
		}
	}

	function keep(value: string): void {
		token = value;
		try {
			if (value === "") localStorage.removeItem(TOKEN);
			else localStorage.setItem(TOKEN, value);
		} catch {
			// A browser that stores nothing is paired until it reloads.
		}
	}

	// ---- What waits here until the Pi answers.

	const memory = new Map<string, Waiting>();
	const database = new Promise<IDBDatabase | undefined>((resolve) => {
		try {
			const asked = indexedDB.open("quickfix", 1);
			asked.onupgradeneeded = () => asked.result.createObjectStore("waiting", { keyPath: "id" });
			asked.onsuccess = () => resolve(asked.result);
			asked.onerror = () => resolve(undefined);
		} catch {
			resolve(undefined);
		}
	});

	async function store<T>(mode: IDBTransactionMode, work: (rows: IDBObjectStore) => IDBRequest<T>): Promise<T> {
		const base = await database;
		if (base === undefined) throw new Error("nothing is stored here");
		return new Promise((resolve, reject) => {
			const asked = work(base.transaction("waiting", mode).objectStore("waiting"));
			asked.onsuccess = () => resolve(asked.result);
			asked.onerror = () => reject(asked.error);
		});
	}

	async function put(row: Waiting): Promise<void> {
		await store("readwrite", (rows) => rows.put(row)).catch(() => memory.set(row.id, row));
		await look();
	}

	async function drop(id: string): Promise<void> {
		memory.delete(id);
		await store("readwrite", (rows) => rows.delete(id)).catch(() => {});
		await look();
	}

	async function look(): Promise<void> {
		const rows = await store("readonly", (all) => all.getAll() as IDBRequest<Waiting[]>).catch(() => []);
		waiting = [...rows, ...memory.values()].sort((a, b) => b.at - a.at);
	}

	// ---- The Pi.

	class Refused extends Error {
		readonly status: number;
		constructor(status: number, message: string) {
			super(message);
			this.status = status;
		}
	}

	async function ask<T>(path: string, init: RequestInit = {}): Promise<T> {
		let answer: Response;
		try {
			answer = await fetch(api + path, {
				...init,
				credentials: "omit",
				headers: { ...init.headers, ...(token === "" ? {} : { Authorization: `Bearer ${token}` }) },
			});
		} catch {
			throw new Refused(0, "Your Pi isn't reachable.");
		}
		const body = (await answer.json().catch(() => undefined)) as
			| { data?: T; error?: { message?: string } }
			| undefined;
		// A tunnel's own error page is no answer of the Pi's.
		if (body?.data === undefined && body?.error === undefined) throw new Refused(0, "Your Pi isn't reachable.");
		if (!answer.ok || body.data === undefined) {
			throw new Refused(answer.status, body.error?.message ?? "Something went wrong.");
		}
		return body.data;
	}

	const json = (value: unknown): RequestInit => ({
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(value),
	});

	/** Unpaired on the Pi: what waits here stays for the next pairing. */
	function unpaired(error: unknown): void {
		if (error instanceof Refused && error.status === 401) {
			keep("");
			problem = "This browser isn't paired any more.";
			if (view !== "closed") view = "pair";
		}
	}

	let flushing = false;
	async function flush(): Promise<void> {
		if (flushing || token === "") return;
		flushing = true;
		try {
			for (const row of [...waiting].reverse()) {
				if (row.refused !== undefined) continue;
				const form = new FormData();
				for (const [name, value] of Object.entries(row.fields)) form.append(name, value);
				row.images.forEach((image, index) => {
					form.append("images", image, `${index + 1}`);
				});
				try {
					// A repeat is taken once: the Pi knows the capture by its `capture_id`.
					const { id } = await ask<{ id: string }>("feedback", { method: "POST", body: form });
					if (open === row.id) open = id;
					await drop(row.id);
				} catch (error) {
					unpaired(error);
					const status = error instanceof Refused ? error.status : 0;
					if (status === 0 || status === 401 || status === 429 || status >= 500) break;
					await put({ ...row, refused: (error as Error).message });
				}
			}
		} finally {
			flushing = false;
		}
		await refresh();
	}

	async function refresh(): Promise<void> {
		if (token === "") return draw();
		try {
			recent = await ask<Recent>(`feedback?release=${encodeURIComponent(release)}`);
			reachable = true;
		} catch (error) {
			unpaired(error);
			reachable = !(error instanceof Refused && error.status === 0);
		}
		draw();
	}

	const captures = (): Capture[] => [
		...waiting.map(
			(row): Capture => ({
				id: row.id,
				text: row.fields.text ?? "",
				at: row.at,
				state: row.refused === undefined ? "waiting" : "refused",
				...(row.refused === undefined ? {} : { message: row.refused }),
			}),
		),
		...(recent?.captures ?? []).filter(({ state }) => state !== "dismissed"),
	];

	const moves = ({ state }: Capture) =>
		state === "waiting" || state === "queued" || state === "working" || state === "shipping";
	const asks = ({ state, live }: Capture) =>
		state === "plan" || state === "needs_you" || state === "ready" || (state === "shipped" && live === true);

	let timer = 0;
	/** Looks again: soon while a sheet shows something under way, now and then while the page is only open. */
	function later(): void {
		clearTimeout(timer);
		if (token === "") return;
		const shown = view === "list" || view === "thread";
		const wait = shown ? 4_000 : captures().some(moves) ? 30_000 : 0;
		if (wait === 0) return;
		timer = window.setTimeout(() => {
			if (document.hidden) later();
			else void (waiting.some((row) => row.refused === undefined) ? flush() : refresh());
		}, wait);
	}

	// ---- What the page knows.

	/** An address without what may be private in it. */
	function bare(address: string): string {
		try {
			const url = new URL(address, location.href);
			const route = url.hash.startsWith("#/") ? url.hash.split("?", 1)[0] : "";
			return `${url.origin}${url.pathname}${route}`;
		} catch {
			return "";
		}
	}

	function record(): void {
		const add = (level: string, value: unknown) => {
			const text = value instanceof Error ? (value.stack ?? String(value)) : String(value);
			// An address in a stack may hold what `bare` leaves out.
			const plain = text.replace(/(https?:\/\/[^\s?#)]+)\?[^\s:)]*/g, "$1");
			errors.push({ level, text: plain.slice(0, 600) });
			if (errors.length > 20) errors.shift();
		};
		addEventListener("error", (event) => {
			if (event instanceof ErrorEvent) add("error", event.error ?? event.message);
		});
		addEventListener("unhandledrejection", (event) => add("unhandled", event.reason));
		const { error } = console;
		console.error = (...words: unknown[]) => {
			add(
				"console",
				words.map((word) => (word instanceof Error ? (word.stack ?? String(word)) : String(word))).join(" "),
			);
			error.apply(console, words);
		};
		try {
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries() as (PerformanceResourceTiming & { responseStatus?: number })[]) {
					if ((entry.responseStatus ?? 0) < 400 || entry.name.startsWith(api)) continue;
					failed.push(`${entry.responseStatus} ${bare(entry.name)}`.slice(0, 300));
					if (failed.length > 20) failed.shift();
				}
			}).observe({ type: "resource", buffered: true });
		} catch {
			// This browser tells nothing about its requests.
		}
	}

	/** The shortest path to `element` that names it alone. */
	function selectorOf(element: Element): string {
		const parts: string[] = [];
		for (let at: Element | null = element; at !== null && at !== document.documentElement; at = at.parentElement) {
			const test = at.getAttribute("data-testid");
			const classes = [...at.classList].filter((name) => /^[a-z][\w-]{1,30}$/i.test(name)).slice(0, 2);
			let part =
				at.id !== ""
					? `#${CSS.escape(at.id)}`
					: test !== null
						? `[data-testid="${CSS.escape(test)}"]`
						: at.localName + classes.map((name) => `.${CSS.escape(name)}`).join("");
			const same =
				at.parentElement === null ? [] : [...at.parentElement.children].filter((one) => one.matches(part));
			if (same.length > 1) {
				const kin = [...at.parentElement!.children].filter((one) => one.localName === at!.localName);
				part += `:nth-of-type(${kin.indexOf(at) + 1})`;
			}
			parts.unshift(part);
			const path = parts.join(" > ");
			if (document.querySelectorAll(path).length === 1 || parts.length === 6) return path.slice(0, 600);
		}
		return parts.join(" > ").slice(0, 600);
	}

	/** The file and component an element is drawn by, as far as a development build tells. */
	function sourceOf(element: Element): { source?: string; component?: string } {
		const marked = element.closest("[data-source]")?.getAttribute("data-source");
		if (marked) return { source: marked.slice(0, 300) };
		type Fiber = {
			return?: Fiber | null;
			type?: unknown;
			_debugSource?: { fileName?: string; lineNumber?: number } | null;
		};
		const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
		let fiber = key === undefined ? undefined : (element as unknown as Record<string, Fiber | undefined>)[key];
		let source: string | undefined;
		let component: string | undefined;
		for (let i = 0; fiber && i < 30 && (source === undefined || component === undefined); i++) {
			const from = fiber._debugSource;
			if (source === undefined && from?.fileName) source = `${from.fileName}:${from.lineNumber ?? 1}`;
			const type = fiber.type as { displayName?: string; name?: string } | string | null | undefined;
			if (component === undefined && typeof type === "function") {
				const { displayName, name } = type as { displayName?: string; name?: string };
				component = displayName ?? name;
			}
			fiber = fiber.return ?? undefined;
		}
		const vue = (element as unknown as { __vueParentComponent?: { type?: { __file?: string } } })
			.__vueParentComponent;
		source ??= vue?.type?.__file;
		return {
			...(source === undefined ? {} : { source: source.slice(-300) }),
			// A production build's names say nothing.
			...(component === undefined || component.length < 3 ? {} : { component: component.slice(0, 100) }),
		};
	}

	function describe(element: Element): Picked {
		// What somebody typed is theirs: a field is named, its value never read.
		const field =
			element.matches("input, textarea, select") || (element instanceof HTMLElement && element.isContentEditable);
		const label = element.getAttribute("aria-label") ?? element.getAttribute("placeholder") ?? "";
		const text = field ? label : ((element as HTMLElement).innerText ?? element.textContent ?? "");
		return { selector: selectorOf(element), text: text.trim().slice(0, 500), ...sourceOf(element) };
	}

	// ---- Drawing.

	type Child = Node | string | false | undefined;
	function h<K extends keyof HTMLElementTagNameMap>(
		name: K,
		set: Record<string, unknown> = {},
		...children: Child[]
	): HTMLElementTagNameMap[K] {
		const made = document.createElement(name);
		for (const [key, value] of Object.entries(set)) {
			if (key.startsWith("on")) made.addEventListener(key.slice(2), value as EventListener);
			else if (key in made && key !== "form" && key !== "list") Object.assign(made, { [key]: value });
			else if (value !== false) made.setAttribute(key, String(value));
		}
		made.append(...children.filter((child): child is Node | string => child !== false && child !== undefined));
		return made;
	}

	const host = document.createElement("quick-fix");
	const root = host.attachShadow({ mode: "open" });
	const style = `
:host{all:initial;color-scheme:light dark}
*{box-sizing:border-box;font:inherit;color:inherit;margin:0}
.all{font:16px/1.45 system-ui,sans-serif;color:light-dark(#171716,#f2f2ee)}
.box,.pill,.tip{position:fixed;z-index:2147483647;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom))}
button{cursor:pointer;min-height:44px;border-radius:8px;padding:0 14px;border:1px solid light-dark(#8d8d86,#83837e);background:none}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid #2f7ea6;outline-offset:2px}
.pill,.tip{background:#171716;color:#fff;border:0;border-radius:24px;box-shadow:0 4px 16px #0005}
.pill{font-weight:600;padding:0 18px}
.pill.asks{background:#1f5f7e}
.tip{display:flex;gap:8px;align-items:center;padding:8px 8px 8px 18px}
.tip button{border-color:#ffffff80;border-radius:18px}
.box{width:400px;max-width:calc(100vw - 32px);max-height:min(640px,calc(100dvh - 32px));overflow:auto;overscroll-behavior:contain;background:light-dark(#fff,#1f1f1e);border:1px solid light-dark(#cfcfc8,#45453f);border-radius:14px;box-shadow:0 12px 40px #0005;padding:14px 16px;display:grid;gap:12px}
header{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:600}
header button{border:0;padding:0;width:44px;margin:-8px -10px -8px 0;font-size:22px}
textarea,input[type=text],select{width:100%;border:1px solid light-dark(#8d8d86,#83837e);border-radius:8px;background:light-dark(#fff,#161615);padding:9px 11px;min-height:44px}
textarea{resize:vertical;min-height:92px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.row>select{flex:1;width:auto}
.main{background:#296482;border-color:#296482;color:#fff;font-weight:600}
.kinds{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.kinds [aria-pressed=true]{background:light-dark(#171716,#f2f2ee);color:light-dark(#fff,#171716)}
.quiet{color:light-dark(#575752,#c3c3be);font-size:14px;overflow-wrap:anywhere}
.said{white-space:pre-wrap;overflow-wrap:anywhere;background:light-dark(#f1f1ec,#2c2c2a);border-radius:9px;padding:9px 12px;max-height:260px;overflow:auto}
.bad{color:light-dark(#a83a34,#f29a93)}
.link{border:0;padding:0;text-decoration:underline;text-underline-offset:.2em}
.item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;text-align:left;width:100%;border:0;border-top:1px solid light-dark(#dcdcd6,#3d3d3a);border-radius:0;padding:10px 2px}
.item span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pics{display:flex;gap:8px;flex-wrap:wrap}
.pics img{height:56px;max-width:110px;object-fit:cover;border-radius:6px;border:1px solid light-dark(#cfcfc8,#45453f);display:block}
.pics button{padding:0;min-height:0;border:0}
label{display:flex;gap:9px;align-items:center;min-height:36px;font-size:14px}
label input{width:18px;height:18px}
.veil{position:fixed;inset:0;z-index:2147483646;cursor:crosshair}
.mark{position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #2f7ea6;background:#2f7ea626;border-radius:4px}
input[type=file]{display:none}
a{color:light-dark(#296482,#8ccbe6)}`;
	// A style element would need the app's policy to allow it; a sheet made here doesn't.
	const css = new CSSStyleSheet();
	css.replaceSync(style);
	root.adoptedStyleSheets = [css];
	const all = h("div", { className: "all" });
	root.append(all);
	// What is typed here is no shortcut of the app's.
	for (const name of ["keydown", "keyup", "keypress"]) {
		host.addEventListener(name, (event) => {
			if ((event as KeyboardEvent).key === "Escape" && name === "keydown") go("closed");
			else if (!hot(event as KeyboardEvent)) event.stopPropagation();
		});
	}

	function go(to: typeof view): void {
		view = to;
		problem = "";
		shown = "";
		draw();
		const first = all.querySelector<HTMLElement>("textarea, input[type=text], .tip button");
		if (to !== "closed") first?.focus({ preventScroll: true });
	}

	/** Runs what a button starts: one at a time, its refusal shown. */
	async function act(work: () => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		problem = "";
		draw();
		try {
			await work();
		} catch (error) {
			unpaired(error);
			problem = (error as Error).message;
		} finally {
			busy = false;
			draw();
		}
	}

	/** What is drawn, as text: a look that found nothing new leaves the page, and the focus in it, alone. */
	let shown = "";
	function draw(): void {
		later();
		const now = JSON.stringify([
			view,
			open,
			problem,
			busy,
			reachable,
			recent,
			waiting.length,
			waiting[0]?.refused,
			draft.kind,
			draft.picked,
			draft.images.length,
		]);
		if (now === shown) return;
		shown = now;
		const focused = root.activeElement?.id;
		const at = all.querySelector(".box")?.scrollTop ?? 0;
		const body = { closed, pair, pick, form, list, thread }[view]();
		all.replaceChildren(...body);
		all.querySelector(".box")?.scrollTo(0, at);
		if (focused) root.getElementById(focused)?.focus({ preventScroll: true });
	}

	const box = (title: string, ...children: Child[]) => [
		h(
			"section",
			{ className: "box", role: "dialog", "aria-label": title },
			h(
				"header",
				{},
				title,
				h("button", { type: "button", "aria-label": "Close", onclick: () => go("closed") }, "×"),
			),
			...children,
			problem !== "" && h("p", { className: "bad", role: "alert" }, problem),
		),
	];
	const button = (label: string, run: () => void, main = false, off = false) =>
		h("button", { type: "button", className: main ? "main" : "", disabled: off || busy, onclick: run }, label);

	function closed(): Node[] {
		if (token === "" || !pill) return [];
		const some = captures();
		const asking = some.filter(asks);
		const label =
			asking.length > 0
				? asking.some(({ state }) => state === "shipped")
					? "Is it fixed?"
					: `Quick fix: ${asking.length} for you`
				: some.some(moves)
					? `Quick fix: ${STATES[some.find(moves)!.state].toLowerCase()}`
					: "Quick fix";
		return [
			h(
				"button",
				{
					type: "button",
					className: `pill${asking.length > 0 ? " asks" : ""}`,
					onclick: () => {
						if (asking.length === 1) openThread(asking[0]!.id);
						else go(asking.length > 0 || some.some(moves) ? "list" : "pick");
					},
				},
				label,
			),
		];
	}

	function openThread(id: string): void {
		open = id;
		reply = "";
		go("thread");
	}

	function pair(): Node[] {
		const code = h("input", {
			type: "text",
			id: "code",
			"aria-label": "Pairing code",
			autocomplete: "off",
			placeholder: "ABCDE-FGHJK",
		});
		const submit = () =>
			void act(async () => {
				const made = await ask<{ token: string }>("pair", json({ code: code.value }));
				keep(made.token);
				if (location.hash === HASH) history.replaceState(history.state, "", location.pathname + location.search);
				begin();
				view = waiting.length > 0 ? "list" : "pick";
			});
		return box(
			"Pair this browser",
			h("p", { className: "quiet" }, "In Pi Roam, open the app and press Pair a device. Type its code here."),
			h(
				"form",
				{
					className: "row",
					onsubmit: (event: Event) => {
						event.preventDefault();
						submit();
					},
				},
				code,
				h("button", { type: "submit", className: "main", disabled: busy }, "Pair"),
			),
		);
	}

	function pick(): Node[] {
		const mark = h("div", { className: "mark", hidden: true });
		const under = (event: MouseEvent) =>
			document
				.elementsFromPoint(event.clientX, event.clientY)
				.find((one) => one !== host && one !== document.documentElement);
		const veil = h("div", {
			className: "veil",
			onpointermove: (event: PointerEvent) => {
				const element = under(event);
				mark.hidden = element === undefined;
				if (element === undefined) return;
				const { left, top, width, height } = element.getBoundingClientRect();
				Object.assign(mark.style, {
					left: `${left}px`,
					top: `${top}px`,
					width: `${width}px`,
					height: `${height}px`,
				});
			},
			onclick: (event: MouseEvent) => {
				const element = under(event);
				begun(element === undefined ? undefined : describe(element));
			},
		});
		return [
			veil,
			mark,
			h(
				"div",
				{ className: "tip" },
				"Click what is wrong",
				button("Skip", () => begun(undefined)),
				button("Cancel", () => go("closed")),
			),
		];
	}

	function begun(picked: Picked | undefined): void {
		draft = { ...draft, picked };
		go("form");
	}

	const addImages = (files: Iterable<Blob>) => {
		const taken = [...files].filter((file) => /^image\/(png|jpeg|webp)$/.test(file.type));
		draft.images = [...draft.images, ...taken].slice(0, 5);
		draw();
	};

	/** One frame of this tab, which the browser asks about first. */
	async function screenshot(): Promise<void> {
		const options = { video: true, preferCurrentTab: true } as DisplayMediaStreamOptions;
		const stream = await navigator.mediaDevices.getDisplayMedia(options).catch(() => undefined);
		if (stream === undefined) return;
		host.style.display = "none";
		try {
			const video = document.createElement("video");
			video.srcObject = stream;
			video.muted = true;
			await video.play();
			// The browser's own dialog and this sheet are gone from the next frames.
			await new Promise((resolve) => setTimeout(resolve, 350));
			const canvas = document.createElement("canvas");
			canvas.width = video.videoWidth;
			canvas.height = video.videoHeight;
			canvas.getContext("2d")!.drawImage(video, 0, 0);
			const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
			if (image !== null) addImages([image]);
		} finally {
			for (const track of stream.getTracks()) track.stop();
			host.style.display = "";
		}
	}

	function form(): Node[] {
		const usual = recent?.usually[draft.kind];
		const text = h("textarea", {
			id: "text",
			"aria-label": "What is wrong?",
			placeholder: "What is wrong?",
			maxLength: 5_000,
			value: draft.text,
			oninput: () => {
				draft.text = text.value;
				send.disabled = draft.text.trim() === "";
			},
			onpaste: (event: ClipboardEvent) => {
				if (event.clipboardData && event.clipboardData.files.length > 0) addImages(event.clipboardData.files);
			},
			onkeydown: (event: KeyboardEvent) => {
				if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit();
			},
		});
		const action = h(
			"select",
			{
				id: "action",
				"aria-label": "What should happen?",
				onchange: () => {
					draft.action = action.value as Action;
				},
			},
			...ACTIONS.filter(([value]) => value !== "ship" || usual === "ship" || recent?.devices === "ship").map(
				([value, label]) => h("option", { value }, value === usual ? `${label} (usual)` : label),
			),
		);
		if (usual === undefined) action.prepend(h("option", { value: "" }, "As your settings say"));
		action.value = draft.action || usual || "";
		const file = h("input", {
			type: "file",
			accept: "image/png,image/jpeg,image/webp",
			multiple: true,
			onchange: () => addImages(file.files ?? []),
		});
		const check = (key: "page" | "errors", label: string) =>
			h(
				"label",
				{},
				h("input", {
					type: "checkbox",
					checked: draft[key],
					onchange: (event: Event) => {
						draft[key] = (event.target as HTMLInputElement).checked;
					},
				}),
				label,
			);
		const found = errors.length + failed.length;
		const submit = () => {
			if (draft.text.trim() !== "") void act(queue);
		};
		const send = h(
			"button",
			{ type: "button", className: "main", disabled: draft.text.trim() === "" || busy, onclick: submit },
			"Send",
		);
		const { picked } = draft;
		return box(
			"Quick fix",
			picked !== undefined &&
				h(
					"p",
					{ className: "quiet" },
					picked.text === "" ? picked.selector : `“${picked.text.slice(0, 80)}”`,
					picked.source === undefined ? "" : ` in ${picked.source.split("/").pop()}`,
					" ",
					h("button", { type: "button", className: "link", onclick: () => begun(undefined) }, "Remove"),
				),
			h(
				"div",
				{ className: "kinds" },
				...KINDS.map(([kind, label]) =>
					h(
						"button",
						{
							type: "button",
							"aria-pressed": String(draft.kind === kind),
							onclick: () => {
								draft.kind = kind;
								draft.action = "";
								draw();
							},
						},
						label,
					),
				),
			),
			text,
			draft.images.length > 0 &&
				h(
					"div",
					{ className: "pics" },
					...draft.images.map((image, index) => {
						const src = URL.createObjectURL(image);
						return h(
							"button",
							{
								type: "button",
								"aria-label": `Remove image ${index + 1}`,
								onclick: () => {
									draft.images = draft.images.filter((one) => one !== image);
									draw();
								},
							},
							h("img", { src, alt: "", onload: () => URL.revokeObjectURL(src) }),
						);
					}),
				),
			h(
				"div",
				{ className: "row" },
				"getDisplayMedia" in (navigator.mediaDevices ?? {}) && button("Screenshot", () => void screenshot()),
				button("Add image", () => file.click()),
				file,
			),
			h(
				"div",
				{},
				check(
					"page",
					`Page ${bare(location.href)
						.replace(/^https?:\/\//, "")
						.slice(0, 60)}`,
				),
				found > 0 && check("errors", `${found} recent ${found === 1 ? "error" : "errors"}`),
			),
			h("div", { className: "row" }, action, send),
		);
	}

	async function queue(): Promise<void> {
		// Without `randomUUID`: a page over plain http has none.
		const id = [...crypto.getRandomValues(new Uint8Array(16))]
			.map((byte) => byte.toString(16).padStart(2, "0"))
			.join("");
		const { picked } = draft;
		const found = draft.errors ? [...errors, ...failed.map((text) => ({ level: "request", text }))] : [];
		const fields: Record<string, string> = {
			capture_id: id,
			text: draft.text.trim(),
			kind: draft.kind,
			os_name: navigator.userAgent.slice(0, 70),
			os_version: `${innerWidth}x${innerHeight}`,
			...(draft.action === "" ? {} : { intent: draft.action }),
			...(release === "" ? {} : { release }),
			...(draft.page ? { url: bare(location.href) } : {}),
			...(picked === undefined ? {} : { element: JSON.stringify(picked) }),
			...(found.length === 0 ? {} : { diagnostics: JSON.stringify(found) }),
		};
		await put({ id, at: Date.now(), fields, images: draft.images });
		draft = blank();
		errors.length = 0;
		failed.length = 0;
		open = id;
		view = "thread";
		await flush();
	}

	function list(): Node[] {
		const some = captures();
		return box(
			"Quick fix",
			!reachable && h("p", { className: "quiet" }, "Your Pi isn't reachable. What you send waits in this browser."),
			h(
				"div",
				{},
				...some.map((capture) =>
					h(
						"button",
						{ type: "button", className: "item", onclick: () => openThread(capture.id) },
						h("span", {}, capture.text),
						h("span", { className: "quiet" }, STATES[capture.state]),
					),
				),
				some.length === 0 && h("p", { className: "quiet" }, "Nothing sent from this browser yet."),
			),
			h(
				"div",
				{ className: "row" },
				button("Report something", () => go("pick"), true),
				button("Unpair", () => {
					keep("");
					recent = undefined;
					go("closed");
				}),
			),
		);
	}

	function thread(): Node[] {
		const capture = captures().find(({ id }) => id === open);
		if (capture === undefined) return list();
		const { id, state, message = "" } = capture;
		const devices = recent?.devices ?? "send";
		const say = (what: string, text?: string) =>
			void act(async () => {
				await ask(`feedback/${id}/reply`, json({ do: what, ...(text === undefined ? {} : { text }) }));
				reply = "";
				await refresh();
			});
		const talks = devices !== "send" && ["plan", "needs_you", "ready", "shipped"].includes(state);
		const words: Partial<Record<Capture["state"], string>> = {
			waiting: "Your Pi isn't reachable. This waits in this browser and is sent when it is back.",
			saved: "Kept in Pi Roam. Nothing runs until you ask.",
			failed: "It stopped. Pi Roam shows why.",
			...(message === "" ? { needs_you: "It can't go on without you. Pi Roam shows why." } : {}),
			...(devices === "send"
				? { plan: "Read and approve the plan in Pi Roam.", ready: "Ship it from Pi Roam." }
				: {}),
			shipped: capture.live
				? "This page runs the change. Does it look right?"
				: "Shipped. It shows here once the app runs a release that has it.",
		};
		const answer = h("textarea", {
			id: "reply",
			"aria-label": state === "shipped" ? "What is still wrong?" : "Reply to the agent",
			placeholder: state === "shipped" ? "What is still wrong?" : "Reply to the agent",
			maxLength: 5_000,
			value: reply,
			oninput: () => {
				reply = answer.value;
			},
		});
		return box(
			STATES[state],
			h("p", {}, capture.text),
			message !== "" && h("p", { className: "said" }, message),
			words[state] !== undefined && h("p", { className: "quiet" }, words[state]!),
			Boolean(capture.size || capture.branch) &&
				h("p", { className: "quiet" }, [capture.size, capture.branch].filter(Boolean).join(" · ")),
			capture.link
				? h("p", {}, h("a", { href: capture.link, target: "_blank", rel: "noreferrer" }, "Pull request"))
				: undefined,
			talks && answer,
			talks &&
				h(
					"div",
					{ className: "row" },
					state === "plan" && button("Go ahead", () => say("approve"), true),
					state === "ready" && devices === "ship" && button("Ship it", () => say("ship"), true),
					state === "shipped" && button("It works", () => say("confirm"), true),
					button(state === "shipped" ? "Still broken" : "Reply", () => {
						if (reply.trim() === "") root.getElementById("reply")?.focus();
						else say("reply", reply.trim());
					}),
				),
			h(
				"div",
				{ className: "row" },
				button("All reports", () => go("list")),
				state === "refused" && button("Remove", () => void drop(id).then(() => go("list"))),
				button("Report something", () => go("pick")),
			),
		);
	}

	// ---- Life.

	const hot = (event: KeyboardEvent) => event.code === "Period" && event.shiftKey && (event.ctrlKey || event.metaKey);

	let begunOnce = false;
	/** From the first moment this browser is paired. */
	function begin(): void {
		if (begunOnce) return;
		begunOnce = true;
		record();
		addEventListener("online", () => void flush());
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden) void refresh();
		});
		addEventListener("keydown", (event) => {
			if (token === "" || !hot(event)) return;
			event.preventDefault();
			go(view === "closed" ? "pick" : "closed");
		});
		void look().then(flush);
	}

	const asked = () => {
		if (location.hash !== HASH) return;
		if (!host.isConnected) document.documentElement.append(host);
		void look().then(() => go(token === "" ? "pair" : "list"));
	};
	addEventListener("hashchange", asked);
	if (token !== "") {
		document.documentElement.append(host);
		begin();
	}
	asked();
}

/** The script as a page loads it. */
export const WIDGET = `(${String(sheet)})();\n`;
