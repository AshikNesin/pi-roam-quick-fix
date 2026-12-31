// An app's settings: one draft, saved together; a refusal keeps what was typed.
import { Button, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Action, AppKind, Devices, Settings, ShipBy } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./quickfix.module.css";

export const SETTINGS_READ = ["settings"] as const;

export function AppSettings({ held, readOnly }: ThingSettingsProps<typeof AppKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const [draft, setDraft] = useState<Partial<Settings>>({});
	const settings = { ...held.data.settings, ...draft };
	// As typed: half a number is no number yet.
	const [lines, setLines] = useState<string>();
	const maxLines = lines === undefined ? settings.maxLines : Number(lines);
	const badLines = !(Number.isInteger(maxLines) && maxLines >= 1 && maxLines <= 10_000);
	const dirty = Object.keys(draft).length > 0 || lines !== undefined;
	const set = (change: Partial<Settings>) => edit !== undefined && setDraft((old) => ({ ...old, ...change }));
	const save = async () => {
		if (edit === undefined || !dirty || badLines) return;
		const result = await action.run((ctx) => edit.configure({ ...settings, maxLines }, ctx));
		if (result.kind !== "done") return;
		setDraft({});
		setLines(undefined);
	};
	const does = [
		{ value: "save", label: t("doSave") },
		{ value: "plan", label: t("doPlan") },
		{ value: "fix", label: t("doFix") },
		{ value: "ship", label: t("doShip") },
	] as const;
	const text = (
		field: "folder" | "base" | "setup" | "check" | "host" | "site",
		placeholder: string,
		note?: string,
	) => (
		<InputRow
			description={note}
			label={t(field)}
			onChange={(value) => set({ [field]: value })}
			onSubmit={() => void save()}
			placeholder={placeholder}
			value={settings[field]}
		/>
	);
	const pick = (field: "onIssue" | "onRequest" | "onOther") => (
		<PickRow<Action>
			label={t(field)}
			onPick={edit === undefined ? undefined : (value) => set({ [field]: value })}
			options={does}
			presentation="dropdown"
			value={settings[field]}
		/>
	);
	return (
		<Stack gap="small">
			<RowList>
				{text("folder", "~/code/shop", t("folderNote"))}
				{text("base", "main", t("baseNote"))}
				{text("setup", "pnpm install", t("setupNote"))}
				{text("check", "pnpm test", t("checkNote"))}
				{pick("onIssue")}
				{pick("onRequest")}
				{pick("onOther")}
				<PickRow<ShipBy>
					label={t("shipBy")}
					onPick={edit === undefined ? undefined : (shipBy) => set({ shipBy })}
					options={[
						{ value: "pull", label: t("shipPull") },
						{ value: "branch", label: t("shipBranch") },
						{ value: "base", label: t("shipBase") },
					]}
					presentation="dropdown"
					value={settings.shipBy}
				/>
				<InputRow
					description={badLines ? t("badLines") : t("maxLinesNote")}
					label={t("maxLines")}
					onChange={(value) => edit !== undefined && setLines(value)}
					onSubmit={() => void save()}
					placeholder="20"
					value={lines ?? String(settings.maxLines)}
				/>
				<PickRow<Devices>
					label={t("mayDevices")}
					onPick={edit === undefined ? undefined : (devices) => set({ devices })}
					options={[
						{ value: "send", label: t("maySend") },
						{ value: "talk", label: t("mayTalk") },
						{ value: "ship", label: t("mayShip") },
					]}
					presentation="dropdown"
					value={settings.devices}
				/>
				{text("site", "https://shop.example.com", t("siteNote"))}
				{text("host", "fix.example.com", t("hostNote"))}
			</RowList>
			<Text>{t("protect")}</Text>
			<TextArea
				aria-label={t("protect")}
				className={styles.instructions}
				maxLength={4_000}
				onChange={(event) => set({ protect: event.currentTarget.value })}
				readOnly={edit === undefined}
				value={settings.protect}
			/>
			<TextArea
				aria-label={t("instructions")}
				className={styles.instructions}
				maxLength={4_000}
				onChange={(event) => set({ instructions: event.currentTarget.value })}
				placeholder={t("instructions")}
				readOnly={edit === undefined}
				value={settings.instructions}
			/>
			{edit !== undefined && (
				<Button disabled={!dirty || badLines} onClick={() => void save()} pending={action.pending}>
					{t("save")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
