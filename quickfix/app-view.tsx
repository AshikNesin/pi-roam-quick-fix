// An app's page. A new app shows how to set it up, step by step, until its first capture arrives; from then on its
// captures, newest first, each with what it needs from you. Below: what is connected, and the line for the website.
import { Button, ButtonLink, Chip, CopyButton, Input, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { type EpochMs, isLoopback } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	RowList,
	type ThingViewProps,
	useAction,
	useLinkHref,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { type ReactNode, useEffect, useState } from "react";
import type { AppKind, Capture, CaptureState, Device } from "./contract.ts";
import { messages } from "./messages.ts";
import { quickfixPlugin } from "./plugin.ts";
import styles from "./quickfix.module.css";

export const SCREEN_READ = ["settings", "captures", "devices"] as const;
type Props = ThingViewProps<typeof AppKind, typeof SCREEN_READ>;
type Held = Props["held"];

const TONE: Record<CaptureState, "neutral" | "positive" | "warning" | "negative"> = {
	saved: "neutral",
	queued: "neutral",
	working: "neutral",
	plan: "warning",
	needs_you: "warning",
	ready: "positive",
	shipping: "neutral",
	shipped: "positive",
	confirmed: "neutral",
	failed: "negative",
	dismissed: "neutral",
};

const when = (time: number) =>
	new Date(time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function AppScreen({ held, thing }: Props) {
	const { settings, captures, devices } = held.data;
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const edit = held.can.edit;
	const open = captures.filter(({ state }) => state !== "dismissed" && state !== "confirmed");
	const done = captures.length - open.length;
	const rows = all ? captures : open;
	// Until something was reported, the page is the way there.
	const fresh = captures.length === 0;
	const tag = `<script src="${originOf(settings.host)}${quickfixPlugin.route("quickfix.js")}" data-app="${thing}" async></script>`;
	return (
		<div className={styles.page}>
			{fresh && edit !== undefined && <Setup held={held} tag={tag} />}
			{fresh && edit === undefined && <Text className={styles.muted}>{t("empty")}</Text>}
			{!fresh && settings.folder === "" && <Text className={styles.warning}>{t("noFolder")}</Text>}
			<ul className={styles.list}>
				{rows.map((capture) => (
					<CaptureRow capture={capture} held={held} key={capture.id} />
				))}
			</ul>
			{done > 0 && (
				<Button density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? t("hideDone") : t("showDone", done)}
				</Button>
			)}
			<Devices devices={devices} held={held} host={settings.host} site={settings.site} />
			{!fresh && edit !== undefined && <Sheet tag={tag} />}
		</div>
	);
}

/** The line that puts Quick fix in a website, to copy. */
function TagLine({ tag }: { tag: string }) {
	return (
		<Stack align="center" direction="row" gap="xSmall">
			<code className={styles.tag}>{tag}</code>
			<CopyButton density="compact" value={tag} />
		</Stack>
	);
}

/** One step of the setup: its number, or a mark once it is done. */
function Step({ done, title, children }: { done: boolean; title: string; children: ReactNode }) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.step} data-done={done}>
			<span aria-hidden="true" className={styles.mark}>
				{done ? "✓" : ""}
			</span>
			<div className={styles.link}>
				<Strong>
					{title}
					{done && <span className={styles.hidden}> ({t("stepDone")})</span>}
				</Strong>
				{children}
			</div>
		</li>
	);
}

/** A new app's page: what to do, in order, with what is done marked. Only what the Pi knows is marked. */
function Setup({ held, tag }: { held: Held; tag: string }) {
	const { t } = useMessages(messages);
	const { settings, devices } = held.data;
	const edit = held.can.edit;
	const action = useAction(held);
	const [folder, setFolder] = useState("");
	const save = async () => {
		if (edit === undefined || folder.trim() === "") return;
		await action.run((ctx) => edit.configure({ ...settings, folder: folder.trim() }, ctx));
	};
	const note = (text: string) => <Text className={styles.muted}>{text}</Text>;
	const connected = devices.length > 0;
	return (
		<section aria-label={t("setupTitle")} className={styles.setup}>
			<Strong>{t("setupTitle")}</Strong>
			{note(t("setupIntro"))}
			<ol className={styles.steps}>
				<Step done={settings.folder !== ""} title={t("stepFolder")}>
					{settings.folder !== "" ? (
						<>
							<code className={styles.tag}>{settings.folder}</code>
							{note(t("stepFolderDone"))}
						</>
					) : (
						<>
							{note(t("stepFolderNote"))}
							<form
								className={styles.pair}
								onSubmit={(event) => {
									event.preventDefault();
									void save();
								}}
							>
								<Input
									aria-label={t("folder")}
									onChange={(event) => setFolder(event.currentTarget.value)}
									placeholder="~/code/shop"
									value={folder}
								/>
								<Button disabled={folder.trim() === ""} pending={action.pending} type="submit">
									{t("save")}
								</Button>
							</form>
							<ErrorLine text={action.error} />
						</>
					)}
				</Step>
				{/* A browser connected from this website: its address is kept from then on. */}
				<Step done={settings.site !== ""} title={t("stepTag")}>
					{note(t("stepTagNote"))}
					<TagLine tag={tag} />
				</Step>
				<Step done={connected} title={t("stepConnect")}>
					{note(connected ? t("stepConnected", devices.map(({ name }) => name).join(", ")) : t("stepConnectNote"))}
				</Step>
				<Step done={false} title={t("stepSend")}>
					{note(t("stepSendNote"))}
				</Step>
			</ol>
		</section>
	);
}

function CaptureRow({ capture, held }: { capture: Capture; held: Held }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const action = useAction(held);
	const edit = held.can.edit;
	const { id, state, session } = capture;
	// A dismissed one too: a slip of the finger loses nothing.
	const still = state !== "queued" && state !== "working" && state !== "shipping";
	const answers = session !== null && ["plan", "needs_you", "ready", "shipped"].includes(state);
	const asks = state === "plan" || state === "needs_you";
	const [replying, setReplying] = useState(false);
	const [text, setText] = useState("");
	const reply = async () => {
		if (edit === undefined || text.trim() === "") return;
		const result = await action.run((ctx) => edit.reply({ capture: id, text: text.trim() }, ctx));
		if (result.kind !== "done") return;
		setText("");
		setReplying(false);
	};
	/** The one thing this state waits for. */
	const next =
		edit === undefined
			? undefined
			: state === "plan"
				? { label: t("approve"), run: edit.approve }
				: state === "ready"
					? { label: t("ship"), run: edit.ship }
					: state === "shipped"
						? { label: t("confirm"), run: edit.confirm }
						: undefined;
	const facts = [
		t(capture.kind),
		when(capture.at),
		capture.device,
		capture.version,
		capture.images > 0 ? t("images", capture.images) : "",
		capture.size,
	].filter((fact) => fact !== "");
	return (
		<li className={styles.capture} data-capture={state}>
			<Stack align="start" direction="row" gap="small">
				<Text className={styles.text}>{capture.text}</Text>
				<Chip.Root density="compact" semantic={TONE[state]}>
					<Chip.Label>{t(state)}</Chip.Label>
				</Chip.Root>
			</Stack>
			<Text className={styles.muted}>{facts.join(" · ")}</Text>
			{capture.url !== "" && <Text className={styles.muted}>{capture.url}</Text>}
			{capture.note !== "" && <Text className={styles.note}>{capture.note}</Text>}
			{capture.branch !== "" && (
				<Stack align="center" direction="row" gap="xSmall">
					<code className={styles.branch}>{capture.branch}</code>
					<CopyButton density="compact" value={capture.branch} />
				</Stack>
			)}
			{edit !== undefined && answers && (asks || replying) && (
				<form
					className={styles.pair}
					onSubmit={(event) => {
						event.preventDefault();
						void reply();
					}}
				>
					<Input
						aria-label={t("replyTo")}
						maxLength={5_000}
						onChange={(event) => setText(event.currentTarget.value)}
						placeholder={t("replyTo")}
						value={text}
					/>
					<Button disabled={text.trim() === ""} hierarchy="secondary" pending={action.pending} type="submit">
						{t("send")}
					</Button>
				</form>
			)}
			<Stack direction="row" gap="small" wrap="wrap">
				{next !== undefined && (
					<Button
						density="compact"
						onClick={() => action.run((ctx) => next.run({ capture: id }, ctx))}
						pending={action.pending}
					>
						{next.label}
					</Button>
				)}
				{capture.link !== "" && (
					<ButtonLink density="compact" hierarchy="secondary" href={capture.link} rel="noreferrer" target="_blank">
						{t("pullRequest")}
					</ButtonLink>
				)}
				{edit !== undefined && answers && !asks && !replying && (
					<Button density="compact" hierarchy="tertiary" onClick={() => setReplying(true)}>
						{t("reply")}
					</Button>
				)}
				{session !== null && (
					<ButtonLink density="compact" hierarchy="secondary" href={href(`/at/w/${session}`)}>
						{t("openSession")}
					</ButtonLink>
				)}
				{edit !== undefined && still && (
					<Button
						density="compact"
						hierarchy={state === "saved" ? "secondary" : "tertiary"}
						onClick={() => action.run((ctx) => edit.fix({ capture: id }, ctx))}
						pending={action.pending}
					>
						{state === "saved" || capture.branch === "" ? t("fix") : t("fixAgain")}
					</Button>
				)}
				{edit !== undefined && state !== "dismissed" && state !== "confirmed" && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => edit.dismiss({ capture: id }, ctx))}
						pending={action.pending}
					>
						{t("dismiss")}
					</Button>
				)}
			</Stack>
			<ErrorLine text={action.error} />
		</li>
	);
}

const originOf = (host: string) => (host === "" ? window.location.origin : `https://${host}`);

/** The line for the website, once the app is set up: to add it to another page, or to serve the file oneself. */
function Sheet({ tag }: { tag: string }) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.devices}>
			<Strong>{t("sheet")}</Strong>
			<Text className={styles.muted}>{t("sheetNote")}</Text>
			<TagLine tag={tag} />
			<Stack align="center" direction="row" gap="small">
				<ButtonLink
					density="compact"
					download="quickfix.js"
					hierarchy="tertiary"
					href={quickfixPlugin.route("quickfix.js")}
				>
					{t("sheetFile")}
				</ButtonLink>
				<Text className={styles.muted}>{t("sheetFileNote")}</Text>
			</Stack>
		</section>
	);
}

function Devices({
	devices,
	held,
	host,
	site,
}: {
	devices: readonly Device[];
	held: Held;
	host: string;
	site: string;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = held.can.edit;
	const [name, setName] = useState("");
	const [typed, setTyped] = useState<string>();
	const address = typed ?? site;
	const [made, setMade] = useState<{ link: string; until: EpochMs; known: readonly string[] }>();
	/** The form for another device is out of the way until somebody wants it. */
	const [adding, setAdding] = useState(false);
	const pair = async () => {
		if (edit === undefined) return;
		const result = await action.run((ctx) => edit.pair({ name: name.trim(), site: address.trim() }, ctx));
		if (result.kind !== "done") return;
		setMade({ ...result.value, known: devices.map((device) => device.id) });
		setName("");
		setTyped(undefined);
		setAdding(false);
	};
	return (
		<section className={styles.devices}>
			<Strong>{t("devices")}</Strong>
			{devices.length === 0 && <Text className={styles.muted}>{t("noDevices")}</Text>}
			{devices.map((device) => (
				<Stack align="center" direction="row" gap="small" key={device.id}>
					<Text className={styles.text}>{device.name}</Text>
					<Text className={styles.muted}>{t("lastUsed", when(device.seenAt))}</Text>
					{edit !== undefined && (
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => action.run((ctx) => edit.unpair({ device: device.id }, ctx))}
							semantic="negative"
						>
							{t("unpair")}
						</Button>
					)}
				</Stack>
			))}
			{edit !== undefined && !adding && (
				<Stack direction="row">
					<Button density="compact" hierarchy="secondary" onClick={() => setAdding(true)}>
						{t("pair")}
					</Button>
				</Stack>
			)}
			{edit !== undefined && adding && (
				<form
					className={styles.link}
					onSubmit={(event) => {
						event.preventDefault();
						void pair();
					}}
				>
					<Text className={styles.muted}>{t("pairNote")}</Text>
					<RowList>
						<InputRow
							label={t("site")}
							onChange={setTyped}
							onSubmit={() => void pair()}
							placeholder="https://shop.example.com"
							value={address}
						/>
						<InputRow
							label={t("deviceName")}
							onChange={(value) => setName(value.slice(0, 80))}
							onSubmit={() => void pair()}
							placeholder={t("noDeviceName")}
							value={name}
						/>
					</RowList>
					<Stack direction="row">
						<Button hierarchy="secondary" pending={action.pending} type="submit">
							{t("pairMake")}
						</Button>
					</Stack>
				</form>
			)}
			{/* Gone once a new device took it. */}
			{made !== undefined && devices.every((device) => made.known.includes(device.id)) && (
				<OneTimeLink host={host} key={made.link} link={made.link} until={made.until} />
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}

/** A link just made: to open or scan elsewhere, and as the command that trades it for a token. */
function OneTimeLink({ host, link, until }: { host: string; link: string; until: EpochMs }) {
	const { t } = useMessages(messages);
	const [over, setOver] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setOver(true), Math.max(0, until - Date.now()));
		return () => clearTimeout(timer);
	}, [until]);
	if (over) return <Text className={styles.muted}>{t("linkOver")}</Text>;
	const opens = !link.startsWith("#");
	const site = opens ? new URL(link) : undefined;
	const here = site !== undefined && isLoopback(site);
	// Where the sheet finds the Pi: a phone that opens the link would look for it on itself.
	const pi = originOf(host);
	const piHere = isLoopback(new URL(pi));
	const body = JSON.stringify({ link });
	const curl = `curl -H 'content-type: application/json' -d '${body}' ${pi}${quickfixPlugin.route("api/v1/connect")}`;
	return (
		<div className={styles.link}>
			{opens && (
				<>
					<Text className={styles.muted}>
						{here
							? t("linkHere", when(until))
							: piHere
								? t("linkPiHere", when(until), pi)
								: t("linkNote", when(until))}
					</Text>
					{piHere && !here && site?.protocol === "https:" && (
						<Text className={styles.muted}>{t("linkAllow")}</Text>
					)}
					<Stack align="center" direction="row" gap="xSmall">
						<Input aria-label={t("link")} className={styles.address} readOnly value={link} />
						<CopyButton density="compact" value={link} />
					</Stack>
					{!here && !piHere && <QrCode label={t("linkCode")} text={link} />}
				</>
			)}
			<Text className={styles.muted}>
				{opens ? t(piHere ? "linkCurlHere" : "linkCurl") : t("linkOnlyCurl", when(until))}
			</Text>
			<Stack align="center" direction="row" gap="xSmall">
				<code className={styles.branch}>{curl}</code>
				<CopyButton density="compact" value={curl} />
			</Stack>
		</div>
	);
}
