// An app's captures, newest first, each with what it needs from you, and the devices that may send.
import {
	Button,
	ButtonLink,
	Chip,
	CodeSnippet,
	CopyButton,
	Input,
	Stack,
	Strong,
	Text,
} from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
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

export function AppScreen({ held }: Props) {
	const { settings, captures, devices } = held.data;
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const edit = held.can.edit;
	const open = captures.filter(({ state }) => state !== "dismissed" && state !== "confirmed");
	const done = captures.length - open.length;
	const rows = all ? captures : open;
	return (
		<div className={styles.page}>
			{settings.folder === "" && <Text className={styles.muted}>{t("noFolder")}</Text>}
			{rows.length === 0 && <Text className={styles.muted}>{t("empty")}</Text>}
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
			<Devices devices={devices} held={held} host={settings.host} />
			{edit !== undefined && <Sheet host={settings.host} />}
		</div>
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

/** The tag that puts the sheet in a web app. */
function Sheet({ host }: { host: string }) {
	const { t } = useMessages(messages);
	const tag = `<script src="/quickfix.js" data-pi="${originOf(host)}" data-release="COMMIT" async></script>`;
	return (
		<section className={styles.devices}>
			<Strong>{t("sheet")}</Strong>
			<Text className={styles.muted}>{t("sheetNote")}</Text>
			<Stack direction="row">
				<ButtonLink
					density="compact"
					download="quickfix.js"
					hierarchy="secondary"
					href={quickfixPlugin.route("quickfix.js")}
				>
					{t("sheetFile")}
				</ButtonLink>
			</Stack>
			<Stack align="center" direction="row" gap="xSmall">
				<code className={styles.branch}>{tag}</code>
				<CopyButton density="compact" value={tag} />
			</Stack>
		</section>
	);
}

function Devices({ devices, held, host }: { devices: readonly Device[]; held: Held; host: string }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = held.can.edit;
	const [name, setName] = useState("");
	const [code, setCode] = useState<{ code: string; until: number; known: readonly string[] }>();
	const origin = originOf(host);
	const pair = async () => {
		if (edit === undefined || name.trim() === "") return;
		const result = await action.run((ctx) => edit.pair({ name: name.trim() }, ctx));
		if (result.kind !== "done") return;
		setCode({ ...result.value, known: devices.map((device) => device.id) });
		setName("");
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
			{edit !== undefined && (
				<form
					className={styles.pair}
					onSubmit={(event) => {
						event.preventDefault();
						void pair();
					}}
				>
					<Input
						aria-label={t("deviceName")}
						maxLength={80}
						onChange={(event) => setName(event.currentTarget.value)}
						placeholder={t("deviceName")}
						value={name}
					/>
					<Button disabled={name.trim() === ""} hierarchy="secondary" pending={action.pending} type="submit">
						{t("pair")}
					</Button>
				</form>
			)}
			{/* Gone once a new device took it. */}
			{code !== undefined && devices.every((device) => code.known.includes(device.id)) && (
				<Stack gap="xSmall">
					<Stack align="center" direction="row" gap="xSmall">
						<CodeSnippet aria-label={t("code")} variant="line">
							{code.code}
						</CodeSnippet>
						<CopyButton density="compact" value={code.code} />
					</Stack>
					<Text className={styles.muted}>{t("codeNote", when(code.until))}</Text>
					<code className={styles.branch}>{`${origin}${quickfixPlugin.route("api/v1/pair")}`}</code>
				</Stack>
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}
