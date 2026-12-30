// An app's settings: one draft, saved together; a refusal keeps what was typed.
import { Button, Stack, TextArea } from "@earendil-works/elanor-react";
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
import type { Action, AppKind, Settings } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./quickfix.module.css";

export const SETTINGS_READ = ["settings"] as const;

export function AppSettings({ held, readOnly }: ThingSettingsProps<typeof AppKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const [draft, setDraft] = useState<Partial<Settings>>({});
	const settings = { ...held.data.settings, ...draft };
	const dirty = Object.keys(draft).length > 0;
	const set = (change: Partial<Settings>) => edit !== undefined && setDraft((old) => ({ ...old, ...change }));
	const save = async () => {
		if (edit === undefined || !dirty) return;
		const result = await action.run((ctx) => edit.configure(settings, ctx));
		if (result.kind === "done") setDraft({});
	};
	const does = [
		{ value: "save", label: t("doSave") },
		{ value: "fix", label: t("doFix") },
	] as const;
	const text = (field: "folder" | "base" | "setup" | "check" | "host", placeholder: string, note?: string) => (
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
				{text("host", "fix.example.com", t("hostNote"))}
			</RowList>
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
				<Button disabled={!dirty} onClick={() => void save()} pending={action.pending}>
					{t("save")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
