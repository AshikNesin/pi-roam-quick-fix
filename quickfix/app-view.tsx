// Quick fix's page: every project that sends here. On top the captures of all of them, newest first, each with what it
// needs from you. Below: the projects, each with its tag and its settings, a project to add, and what is connected.
import { Button, ButtonLink, Chip, CopyButton, Input, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { type EpochMs, isLoopback, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowList,
	type ThingViewProps,
	useAction,
	useLinkHref,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { type ReactNode, useEffect, useState } from "react";
import { ProjectSettings } from "./app-settings.tsx";
import type { AppKind, Capture, CaptureState, Device, Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { quickfixPlugin } from "./plugin.ts";
import styles from "./quickfix.module.css";

export const SCREEN_READ = ["projects", "captures", "devices"] as const;
type Props = ThingViewProps<typeof AppKind, typeof SCREEN_READ>;
export type Held = Props["held"];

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

const originOf = (host: string) => (host === "" ? window.location.origin : `https://${host}`);

/** The line that puts Quick fix in a project's web app: it names the project, so what that app sends goes there. */
const tagOf = ({ id, settings }: Project) =>
	`<script src="${originOf(settings.host)}${quickfixPlugin.route("quickfix.js")}" data-app="${id}" async></script>`;

/** Where a capture stands for the person: the columns of the board, in the order they are read. */
const COLUMNS = [
	{ id: "needsYou", states: ["plan", "needs_you", "ready", "failed"] },
	{ id: "inProgress", states: ["queued", "working", "shipping"] },
	{ id: "toCheck", states: ["shipped"] },
	{ id: "later", states: ["saved"] },
] as const satisfies readonly { id: string; states: readonly CaptureState[] }[];

type Tab = "captures" | "projects";

export function AppScreen({ held }: Props) {
	const { projects, captures, devices } = held.data;
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	// What is there to do decides where the page opens: the board, or the way to a first capture. It stays where it
	// was opened: a capture that arrives takes nobody out of a form.
	const [tab, setTab] = useState<Tab>(() => (edit !== undefined && captures.length === 0 ? "projects" : "captures"));
	const [all, setAll] = useState(false);
	/** The one project whose captures show; `""`: every project's. */
	const [only, setOnly] = useState("");
	const names = new Map(projects.map(({ id, name }) => [id, name]));
	const several = projects.length > 1;
	const theirs = captures.filter(({ project }) => only === "" || !names.has(only) || project === only);
	const done = theirs.filter(({ state }) => state === "dismissed" || state === "confirmed");
	const waiting = captures.filter(({ state }) => (COLUMNS[0].states as readonly string[]).includes(state)).length;
	const card = (capture: Capture) => (
		<CaptureCard
			capture={capture}
			held={held}
			key={capture.id}
			project={several ? (names.get(capture.project) ?? "") : ""}
		/>
	);
	return (
		<div className={styles.page}>
			<div className={styles.bar}>
				<div className={styles.tabs} role="tablist">
					{(["captures", "projects"] as const).map((one) => (
						<button
							aria-selected={tab === one}
							className={styles.tab}
							key={one}
							onClick={() => setTab(one)}
							role="tab"
							type="button"
						>
							{t(one === "captures" ? "view" : "projects")}
						</button>
					))}
				</div>
				{waiting > 0 && (
					<Chip.Root density="compact" semantic="warning">
						<Chip.Label>{t("waiting", waiting)}</Chip.Label>
					</Chip.Root>
				)}
				{tab === "captures" && several && captures.length > 0 && (
					<select
						aria-label={t("show")}
						className={styles.filter}
						onChange={(event) => setOnly(event.currentTarget.value)}
						value={names.has(only) ? only : ""}
					>
						<option value="">{t("everyProject")}</option>
						{projects.map(({ id, name }) => (
							<option key={id} value={id}>
								{name}
							</option>
						))}
					</select>
				)}
			</div>
			{tab === "captures" && (
				<div role="tabpanel">
					{captures.length === 0 ? (
						<div className={styles.blank}>
							<Text className={styles.muted}>{t(projects.length === 0 ? "noProjects" : "empty")}</Text>
							{edit !== undefined && (
								<Stack direction="row">
									<Button hierarchy="secondary" onClick={() => setTab("projects")}>
										{t(projects.length === 0 ? "addProject" : "setUp")}
									</Button>
								</Stack>
							)}
						</div>
					) : (
						<>
							<div className={styles.board}>
								{COLUMNS.map(({ id, states }) => {
									const rows = theirs.filter(({ state }) => (states as readonly string[]).includes(state));
									return (
										<section
											aria-label={t(id)}
											className={styles.column}
											data-column={id}
											data-empty={rows.length === 0}
											key={id}
										>
											<div className={styles.columnHead}>
												<Strong>{t(id)}</Strong>
												<span className={styles.count}>{rows.length}</span>
											</div>
											{rows.length === 0 ? (
												<Text className={styles.muted}>{t(`${id}None`)}</Text>
											) : (
												<ul className={styles.cards}>{rows.map(card)}</ul>
											)}
										</section>
									);
								})}
							</div>
							{done.length > 0 && (
								<div className={styles.done}>
									<Stack direction="row">
										<Button density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
											{all ? t("hideDone") : t("showDone", done.length)}
										</Button>
									</Stack>
									{all && <ul className={styles.cards}>{done.map(card)}</ul>}
								</div>
							)}
						</>
					)}
				</div>
			)}
			{tab === "projects" && (
				<div className={styles.narrow} role="tabpanel">
					<section className={styles.devices}>
						{projects.length === 0 && (
							<Text className={styles.muted}>{t(edit === undefined ? "empty" : "noProjects")}</Text>
						)}
						{projects.map((project) => (
							<ProjectRow
								connected={devices.map(({ name }) => name)}
								fresh={captures.every((capture) => capture.project !== project.id)}
								held={held}
								key={project.id}
								project={project}
							/>
						))}
						{edit !== undefined && <AddProject added={projects.map(({ workspace }) => workspace)} held={held} />}
					</section>
					{projects.length > 0 && <Devices devices={devices} held={held} projects={projects} />}
				</div>
			)}
		</div>
	);
}

/** The projects of Coding that aren't here yet, to add with one press: where the code is comes with the project. */
function AddProject({ added, held }: { added: readonly WorkspaceId[]; held: Held }) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const action = useAction(held);
	const hold = useWorkspace(PI_WORKSPACE, CHILDREN);
	const [picked, setPicked] = useState("");
	if (edit === undefined || hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <ErrorLine text={hold.kind === "failed" ? hold.error : t("noPlaces")} />;
	// A project holds sessions; a session at the top holds nothing, and is no place to make them in.
	const left = hold.held.data.children.rows.filter(
		(row) => !row.leaf && row.presence.kind === "present" && !added.includes(row.workspace),
	);
	const chosen = left.find((row) => row.workspace === picked) ?? (left.length === 1 ? left[0] : undefined);
	const add = async () => {
		if (chosen === undefined) return;
		const result = await action.run((ctx) => edit.add({ workspace: chosen.workspace, name: chosen.name }, ctx));
		if (result.kind === "done") setPicked("");
	};
	if (left.length === 0)
		return <Text className={styles.muted}>{t(added.length === 0 ? "noPlaces" : "allAdded")}</Text>;
	return (
		<form
			className={styles.link}
			onSubmit={(event) => {
				event.preventDefault();
				void add();
			}}
		>
			<RowList>
				<PickRow
					description={t("addNote")}
					label={t("addProject")}
					onPick={setPicked}
					options={left.map((row) => ({ value: row.workspace as string, label: row.name }))}
					placeholder={t("connectPick")}
					presentation="dropdown"
					value={chosen?.workspace ?? ""}
				/>
			</RowList>
			<Stack direction="row">
				<Button disabled={chosen === undefined} hierarchy="secondary" pending={action.pending} type="submit">
					{t("add")}
				</Button>
			</Stack>
			<ErrorLine text={action.error} />
		</form>
	);
}

const CHILDREN = ["children"] as const;

/** One project: its name and folder, and on a press its tag or its settings. A new one shows how to send from it. */
function ProjectRow({
	connected,
	fresh,
	held,
	project,
}: {
	connected: readonly string[];
	fresh: boolean;
	held: Held;
	project: Project;
}) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const [open, setOpen] = useState<"tag" | "settings">();
	const { name, settings } = project;
	const shows = open ?? (fresh && edit !== undefined ? "tag" : undefined);
	const toggle = (what: "tag" | "settings") => setOpen(shows === what && !fresh ? undefined : what);
	return (
		<div className={styles.project} data-project={project.id}>
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Text className={styles.text}>{name}</Text>
				{settings.folder === "" ? (
					<Text className={styles.warning}>{t("noFolder")}</Text>
				) : (
					<code className={styles.branch}>{settings.folder}</code>
				)}
				{edit !== undefined && (
					<>
						<Button
							aria-expanded={shows === "tag"}
							aria-label={t("tagOf", name)}
							density="compact"
							hierarchy="tertiary"
							onClick={() => toggle("tag")}
						>
							{t("tag")}
						</Button>
						<Button
							aria-expanded={shows === "settings"}
							aria-label={t("settingsOf", name)}
							density="compact"
							hierarchy="tertiary"
							onClick={() => toggle("settings")}
						>
							{t("settings")}
						</Button>
					</>
				)}
			</Stack>
			{shows === "tag" && fresh && <Setup connected={connected} project={project} />}
			{shows === "tag" && !fresh && <Sheet tag={tagOf(project)} />}
			{shows === "settings" && (
				<ProjectSettings held={held} onRemoved={() => setOpen(undefined)} project={project} />
			)}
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

/** A new project: what to do, in order, with what is done marked. Only what the Pi knows is marked. */
function Setup({ connected, project }: { connected: readonly string[]; project: Project }) {
	const { t } = useMessages(messages);
	const { settings } = project;
	const note = (text: string) => <Text className={styles.muted}>{text}</Text>;
	return (
		<section aria-label={t("setupTitle", project.name)} className={styles.setup}>
			{note(t("setupIntro"))}
			<ol className={styles.steps}>
				{/* A browser connected from this website: its address is kept from then on. */}
				<Step done={settings.site !== ""} title={t("stepTag")}>
					{note(t("stepTagNote"))}
					<TagLine tag={tagOf(project)} />
				</Step>
				<Step done={connected.length > 0} title={t("stepConnect")}>
					{note(connected.length > 0 ? t("stepConnected", connected.join(", ")) : t("stepConnectNote"))}
				</Step>
				<Step done={false} title={t("stepSend")}>
					{note(t("stepSendNote"))}
				</Step>
			</ol>
		</section>
	);
}

/**
 * A capture on the board: what was sent, what the agent said, and the one thing it waits for. The rest (where it came
 * from, its branch, starting over, closing it) is behind More.
 */
function CaptureCard({ capture, held, project }: { capture: Capture; held: Held; project: string }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const action = useAction(held);
	const edit = held.can.edit;
	const { id, state, session } = capture;
	// A dismissed one too: a slip of the finger loses nothing.
	const still = state !== "queued" && state !== "working" && state !== "shipping";
	const answers = session !== null && ["plan", "needs_you", "ready", "shipped"].includes(state);
	const asks = state === "plan" || state === "needs_you";
	const [more, setMore] = useState(false);
	const [replying, setReplying] = useState(false);
	const [text, setText] = useState("");
	const reply = async () => {
		if (edit === undefined || text.trim() === "") return;
		const result = await action.run((ctx) => edit.reply({ capture: id, text: text.trim() }, ctx));
		if (result.kind !== "done") return;
		setText("");
		setReplying(false);
	};
	const again = state === "saved" || capture.branch === "" ? t("fix") : t("fixAgain");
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
						: state === "saved" || state === "failed"
							? { label: again, run: edit.fix }
							: undefined;
	const starts = state === "saved" || state === "failed";
	const facts = [project, t(capture.kind), when(capture.at)].filter((fact) => fact !== "");
	const details = [
		capture.device,
		capture.version,
		capture.images > 0 ? t("images", capture.images) : "",
		capture.size,
	].filter((fact) => fact !== "");
	return (
		<li className={styles.card} data-capture={state} data-open={more}>
			<Text className={styles.cardText}>{capture.text}</Text>
			<Stack align="center" direction="row" gap="xSmall" wrap="wrap">
				<Chip.Root density="compact" semantic={TONE[state]}>
					<Chip.Label>{t(state)}</Chip.Label>
				</Chip.Root>
				<Text className={styles.muted}>{facts.join(" · ")}</Text>
			</Stack>
			{capture.note !== "" && <Text className={styles.cardNote}>{capture.note}</Text>}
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
			{more && (
				<div className={styles.link}>
					{details.length > 0 && <Text className={styles.muted}>{details.join(" · ")}</Text>}
					{capture.url !== "" && <Text className={styles.muted}>{capture.url}</Text>}
					{capture.branch !== "" && (
						<Stack align="center" direction="row" gap="xSmall">
							<code className={styles.branch}>{capture.branch}</code>
							<CopyButton density="compact" value={capture.branch} />
						</Stack>
					)}
				</div>
			)}
			<Stack align="center" direction="row" gap="small" wrap="wrap">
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
				{session !== null && (
					<ButtonLink density="compact" hierarchy="secondary" href={href(`/at/w/${session}`)}>
						{t("openSession")}
					</ButtonLink>
				)}
				{more && edit !== undefined && answers && !asks && !replying && (
					<Button density="compact" hierarchy="tertiary" onClick={() => setReplying(true)}>
						{t("reply")}
					</Button>
				)}
				{more && edit !== undefined && still && !starts && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => edit.fix({ capture: id }, ctx))}
						pending={action.pending}
					>
						{again}
					</Button>
				)}
				{more && edit !== undefined && state !== "dismissed" && state !== "confirmed" && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => edit.dismiss({ capture: id }, ctx))}
						pending={action.pending}
					>
						{t("dismiss")}
					</Button>
				)}
				<Button
					aria-expanded={more}
					aria-label={t(more ? "lessOf" : "moreOf", capture.text.slice(0, 60))}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setMore(!more)}
				>
					{t(more ? "less" : "more")}
				</Button>
			</Stack>
			<ErrorLine text={action.error} />
		</li>
	);
}

/** The line for the website, once the project sends: to add it to another page, or to serve the file oneself. */
function Sheet({ tag }: { tag: string }) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.link}>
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
	projects,
}: {
	devices: readonly Device[];
	held: Held;
	projects: readonly Project[];
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = held.can.edit;
	const [name, setName] = useState("");
	const [typed, setTyped] = useState<string>();
	/** The project a one-time link is for: its web app is where the link opens. */
	const [picked, setPicked] = useState("");
	const project = projects.find(({ id }) => id === picked) ?? projects[0]!;
	const { host, site } = project.settings;
	const address = typed ?? site;
	const [made, setMade] = useState<{ link: string; until: EpochMs; known: readonly string[] }>();
	/** The form for another device is out of the way until somebody wants it. */
	const [adding, setAdding] = useState(false);
	const pair = async () => {
		if (edit === undefined) return;
		const result = await action.run((ctx) =>
			edit.pair({ project: project.id, name: name.trim(), site: address.trim() }, ctx),
		);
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
						{projects.length > 1 && (
							<PickRow
								label={t("connectApp")}
								onPick={(id) => {
									setPicked(id);
									setTyped(undefined);
								}}
								options={projects.map(({ id, name }) => ({ value: id, label: name }))}
								presentation="dropdown"
								value={project.id}
							/>
						)}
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
