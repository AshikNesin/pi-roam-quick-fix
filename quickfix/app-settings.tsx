// A project's settings, in its row on Quick fix's page: one draft, saved together; a refusal keeps what was typed.
import { Button, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, InputRow, PickRow, RowList, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Held } from "./app-view.tsx";
import type { Action, Devices, Project, Settings, ShipBy } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./quickfix.module.css";

export function ProjectSettings({ held, project, onRemoved }: { held: Held; project: Project; onRemoved: () => void }) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const action = useAction(held);
	const [draft, setDraft] = useState<Partial<Settings>>({});
	const [named, setNamed] = useState<string>();
	/** Removing takes a second press: the project's captures go with it. */
	const [removing, setRemoving] = useState(false);
	const name = named ?? project.name;
	const settings = { ...project.settings, ...draft };
	// As typed: half a number is no number yet.
	const [lines, setLines] = useState<string>();
	const maxLines = lines === undefined ? settings.maxLines : Number(lines);
	const badLines = !(Number.isInteger(maxLines) && maxLines >= 1 && maxLines <= 10_000);
	const dirty = Object.keys(draft).length > 0 || lines !== undefined || named !== undefined;
	const set = (change: Partial<Settings>) => edit !== undefined && setDraft((old) => ({ ...old, ...change }));
	const save = async () => {
		if (edit === undefined || !dirty || badLines || name.trim() === "") return;
		const result = await action.run((ctx) =>
			edit.configure({ project: project.id, name: name.trim(), settings: { ...settings, maxLines } }, ctx),
		);
		if (result.kind !== "done") return;
		setDraft({});
		setLines(undefined);
		setNamed(undefined);
	};
	const remove = async () => {
		if (edit === undefined) return;
		const result = await action.run((ctx) => edit.remove({ project: project.id }, ctx));
		if (result.kind === "done") onRemoved();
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
				<InputRow
					label={t("projectName")}
					onChange={(value) => edit !== undefined && setNamed(value.slice(0, 200))}
					onSubmit={() => void save()}
					value={name}
				/>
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
				<Stack direction="row" gap="small">
					<Button
						disabled={!dirty || badLines || name.trim() === ""}
						onClick={() => void save()}
						pending={action.pending}
					>
						{t("save")}
					</Button>
					{removing ? (
						<>
							<Button
								hierarchy="secondary"
								onClick={() => void remove()}
								pending={action.pending}
								semantic="negative"
							>
								{t("removeSure")}
							</Button>
							<Button hierarchy="tertiary" onClick={() => setRemoving(false)}>
								{t("keep")}
							</Button>
						</>
					) : (
						<Button hierarchy="tertiary" onClick={() => setRemoving(true)} semantic="negative">
							{t("remove")}
						</Button>
					)}
				</Stack>
			)}
			{removing && <Text className={styles.muted}>{t("removeNote")}</Text>}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
