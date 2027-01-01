// Approving a browser: a web app opened this with its request in the address. Opening it changes nothing; only Approve
// does. What comes of it goes to the site shown here, and only there.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	InputRow,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { ModalRouteProps } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useState } from "react";
import { type Asked, browserName, Connect, type Connectable, LINK_MS } from "./connect.ts";
import { messages } from "./messages.ts";
import styles from "./quickfix.module.css";

const NO_READ = [] as const;
type App = Static<typeof Connectable>;
type Request = NonNullable<Asked>;

/** How long the page that asked has to say it took the answer. */
const TAKEN_MS = 1_500;
/** Approve waits this long after the page comes to the front: a click meant for the page before it lands on nothing. */
const ARMED_MS = 500;

export function ConnectScreen({ route, close }: ModalRouteProps<Asked>) {
	const { t } = useMessages(messages);
	const asked = route.value;
	// As this browser opened it: a request that turns old meanwhile is refused where it is taken.
	const [now] = useState(() => Date.now());
	return (
		<SheetFrame onClose={close} title={t("connect")}>
			<div className={styles.link}>
				{asked === undefined ? (
					<Text>{t("connectBroken")}</Text>
				) : now - asked.at > LINK_MS ? (
					<Text>{t("connectOver")}</Text>
				) : (
					<Owners asked={asked} />
				)}
			</div>
		</SheetFrame>
	);
}

function Owners({ asked }: { asked: Request }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Connect, {}, NO_READ);
	if (hold.kind === "loading") return null;
	// Its admission: anybody but an owner holds nothing.
	if (hold.kind === "unavailable") return <Text>{t("ownerOnly")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	return <Approval asked={asked} held={hold.held} />;
}

/**
 * Brings `answer` to the page that asked: by a message to it, which only a page of `origin` gets, else by going to
 * `back` in this tab, if there is one. Answers whether that page took it.
 */
async function bring(answer: { challenge: string; grant?: string }, origin: string, back?: string): Promise<boolean> {
	const opener = window.opener as Window | null;
	if (opener !== null) {
		const taken = await new Promise<boolean>((resolve) => {
			const end = (took: boolean) => {
				clearTimeout(timer);
				removeEventListener("message", heard);
				resolve(took);
			};
			const heard = (event: MessageEvent) => {
				if (event.origin === origin && event.data?.quickfixTook === answer.challenge) end(true);
			};
			const timer = setTimeout(() => end(false), TAKEN_MS);
			addEventListener("message", heard);
			opener.postMessage({ quickfix: answer }, origin);
		});
		if (taken) return true;
	}
	if (back === undefined) return false;
	const { challenge, grant } = answer;
	location.assign(
		`${back}${grant === undefined ? `#quickfix-denied=${challenge}` : `#quickfix-grant=${challenge}.${grant}`}`,
	);
	return false;
}

function Approval({ asked, held }: { asked: Request; held: Held<typeof Connect, typeof NO_READ> }) {
	const { t } = useMessages(messages);
	const { challenge, origin } = asked;
	/** The tag in the web app names its app: there is nothing to choose. */
	const named = asked.app !== "";
	const { apps: listApps, approve } = held.plain;
	const listing = useAction(held);
	const action = useAction(held);
	const [apps, setApps] = useState<readonly App[]>();
	const [picked, setPicked] = useState("");
	const [name, setName] = useState(() => browserName(navigator.userAgent));
	const [ended, setEnded] = useState<"connectDone" | "connectDenied">();
	const armed = useArmed();
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens.
	useEffect(() => {
		void listing.run(async (ctx) => {
			const all = await listApps({}, ctx);
			setApps(all);
			if (named) {
				if (all.some((one) => one.app === asked.app)) setPicked(asked.app);
				return;
			}
			// The one at this site, else the only one. Between several an owner chooses.
			const known = all.filter(({ site }) => siteOf(site) === origin);
			const [first, ...more] = known.length > 0 ? known : all;
			if (first !== undefined && more.length === 0) setPicked(first.app);
		});
	}, []);
	const end = async (how: "connectDone" | "connectDenied", grant?: string, back?: string) => {
		setEnded(how);
		if (await bring(grant === undefined ? { challenge } : { challenge, grant }, origin, back)) window.close();
	};
	// Denied, it goes to no site but an app's own: one nobody here knows would only get a visitor.
	const deny = () => end("connectDenied", undefined, apps?.find(({ site }) => siteOf(site) === origin)?.site);
	const press = async () => {
		const result = await action.run((ctx) => approve({ app: picked, name: name.trim(), origin, challenge }, ctx));
		if (result.kind === "done") await end("connectDone", result.value.grant, result.value.back);
	};
	const note = (text: ReactNode) => <Text className={styles.muted}>{text}</Text>;
	if (ended !== undefined) return <Text role="status">{t(ended)}</Text>;
	if (apps === undefined) return <ErrorLine text={listing.error} />;
	if (apps.length === 0) return <Text>{t("connectNoApp")}</Text>;
	// Another Pi's app, or one that was deleted: approving any other would send this site's bugs to the wrong code.
	if (named && apps.every((one) => one.app !== asked.app)) return <Text>{t("connectUnknown")}</Text>;
	const app = apps.find((one) => one.app === picked);
	const only = named ? app : apps.length === 1 ? apps[0] : undefined;
	const elsewhere = app !== undefined && app.site !== "" && siteOf(app.site) !== origin;
	return (
		<>
			<RowList>
				{only !== undefined ? (
					<ValueRow label={t("connectApp")} value={only.name} />
				) : (
					<PickRow
						label={t("connectApp")}
						onPick={setPicked}
						options={apps.map((one) => ({ value: one.app, label: one.name }))}
						placeholder={t("connectPick")}
						presentation="dropdown"
						value={picked}
					/>
				)}
				<ValueRow label={t("connectSite")} value={origin} />
				<ValueRow label={t("connectBrowser")} value={browserName(navigator.userAgent)} />
				<InputRow label={t("deviceName")} onChange={(value) => setName(value.slice(0, 80))} value={name} />
			</RowList>
			{elsewhere && <Text className={styles.warning}>{t("connectOther", app.name, new URL(app.site).origin)}</Text>}
			{note(t("connectNote"))}
			<Stack direction="row" gap="small">
				<Button
					disabled={!armed || app === undefined || name.trim() === ""}
					onClick={() => void press()}
					pending={action.pending}
				>
					{t("connectApprove")}
				</Button>
				<Button disabled={action.pending} hierarchy="secondary" onClick={() => void deny()}>
					{t("connectDeny")}
				</Button>
			</Stack>
			<ErrorLine text={action.error} />
		</>
	);
}

const siteOf = (address: string) => (address === "" ? undefined : new URL(address).origin);

function useArmed(): boolean {
	const [armed, setArmed] = useState(false);
	useEffect(() => {
		let timer = 0;
		const front = () => {
			setArmed(false);
			clearTimeout(timer);
			timer = window.setTimeout(() => setArmed(true), ARMED_MS);
		};
		front();
		addEventListener("focus", front);
		return () => {
			clearTimeout(timer);
			removeEventListener("focus", front);
		};
	}, []);
	return armed;
}
