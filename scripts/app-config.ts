import { z } from "zod";
import { HOSTED_SETTINGS, loadConfig } from "../src/config.ts";
import { ENVS, SUBSCRIPTION, type Target } from "./envs.ts";
import type { AppSecret } from "./secrets-manifest.ts";
import type { Values } from "./secrets-sync-lib.ts";

const appSchema = z.object({
	env: z.array(
		z.object({ name: z.string(), value: z.string().nullish(), secretRef: z.string().nullish() }),
	),
	secretNames: z.array(z.string()).nullish(),
	identities: z.record(z.string(), z.object({ clientId: z.string() })),
});

type App = z.infer<typeof appSchema>;

export const APP_QUERY =
	"{env: properties.template.containers[0].env, secretNames: properties.configuration.secrets[].name, identities: identity.userAssignedIdentities}";

export function appArgs(target: Target): string[] {
	return [
		"--subscription",
		SUBSCRIPTION,
		"--resource-group",
		ENVS[target].resourceGroup,
		"--name",
		ENVS[target].app,
		"--only-show-errors",
	];
}

export function appSnapshot(target: Target, stdout: string): App {
	const result = appSchema.safeParse(JSON.parse(stdout));
	if (!result.success) throw new Error("Azure didn't return the Container App environment.");
	if (result.data.env.find(({ name }) => name === "PIXEL_PHONE_ENV")?.value !== target) {
		throw new Error(`The Container App doesn't have PIXEL_PHONE_ENV=${target}.`);
	}
	return result.data;
}

export function runningConfig(app: App, secrets: readonly AppSecret[], vault: Values) {
	const mounted = new Map(app.env.map((entry) => [entry.name, entry]));
	const config: NodeJS.ProcessEnv = {};
	for (const name of HOSTED_SETTINGS) {
		const setting = mounted.get(name);
		if (setting?.secretRef)
			throw new Error(`${name} is configured as a secret reference in Azure.`);
		config[name] = setting?.value ?? undefined;
	}
	for (const { env, vault: name } of secrets) {
		const setting = mounted.get(env);
		if (!setting) continue;
		if (setting.secretRef !== name) throw new Error(`${env} must reference ${name} in Azure.`);
		config[env] = vault.get(name);
	}
	return config;
}

/** An omitted key leaves the running setting alone. An empty assignment removes it. */
export function planAppConfig(
	target: Target,
	app: App,
	secrets: readonly AppSecret[],
	local: NodeJS.ProcessEnv,
	vault: Values,
) {
	const current = runningConfig(app, secrets, vault);
	const desired = { ...current };
	const set: string[] = [];
	const remove: string[] = [];
	const changed: string[] = [];
	const references: string[] = [];
	const mounted = new Set(app.env.map(({ name }) => name));
	const managed = new Map(secrets.map(({ env, vault }) => [env, vault]));

	for (const key of [...HOSTED_SETTINGS, ...managed.keys()]) {
		const localValue = local[key];
		const secretName = managed.get(key);
		if (localValue !== undefined) {
			const value = localValue.trim() === "" ? undefined : localValue;
			desired[key] = value;
			if (value === undefined && mounted.has(key)) {
				remove.push(key);
				changed.push(key);
			} else if (value !== undefined && (secretName ? !mounted.has(key) : value !== current[key])) {
				set.push(`${key}=${secretName ? `secretref:${secretName}` : value}`);
				changed.push(key);
			}
		}
		if (secretName && mounted.has(key) && localValue === undefined && current[key] === undefined) {
			throw new Error(
				`The running app references a missing secret, ${secretName}. Set or clear ${key} in the env file.`,
			);
		}
		if (secretName && desired[key] !== undefined && !app.secretNames?.includes(secretName)) {
			references.push(secretName);
		}
	}
	const config = loadConfig({
		...desired,
		PIXEL_PHONE_ENV: target,
		AZURE_STORAGE_ACCOUNT_NAME:
			app.env.find(({ name }) => name === "AZURE_STORAGE_ACCOUNT_NAME")?.value ?? undefined,
	});
	if (config.homeAssistant && !config.homeAssistant.url.startsWith("https://")) {
		throw new Error("HOME_ASSISTANT_URL must use HTTPS in Azure.");
	}
	if (target === "prod" && desired.HOME_ASSISTANT_RINGING_ENTITY?.endsWith("_dev")) {
		throw new Error("HOME_ASSISTANT_RINGING_ENTITY must use the prod helper in prod.");
	}

	return { set, remove, changed, references };
}

export function appIdentity(app: App): string {
	const clientId = app.env.find(({ name }) => name === "AZURE_CLIENT_ID")?.value;
	const id = Object.entries(app.identities).find(
		([, identity]) => identity.clientId === clientId,
	)?.[0];
	if (!id) throw new Error("The Container App's managed identity couldn't be found.");
	return id;
}
