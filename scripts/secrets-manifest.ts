/**
 * Loads and validates `infra/secrets.manifest.yaml`: the secrets pixel-phone keeps in
 * Azure Key Vault. Names and metadata only; values never pass through here.
 * Used by `just validate-secrets` and the config, secrets and tfvars sync commands.
 *
 * Two groups, as in Pixel: `app` secrets reach the Container App as environment
 * variables; `tooling` secrets are files only the laptop tools read (the stack's
 * terraform.tfvars).
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

export const MANIFEST_FILE = "infra/secrets.manifest.yaml";

/** Azure Key Vault secret names: letters, digits and dashes, up to 127. Kept lowercase here. */
const vaultName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,126}$/, {
	error: "must be lowercase letters, digits and dashes (a Key Vault secret name)",
});
const envName = z.string().regex(/^[A-Z][A-Z0-9_]*$/, {
	error: "must be an environment variable name like TELNYX_API_KEY",
});
const description = z.string().trim().min(1).max(200);

const appEntry = z.strictObject({
	vault: vaultName,
	group: z.literal("app"),
	env: envName,
	description,
});

const toolingEntry = z.strictObject({
	vault: vaultName,
	group: z.literal("tooling"),
	description,
});

const entrySchema = z.discriminatedUnion("group", [appEntry, toolingEntry]);

const manifestSchema = z.strictObject({
	version: z.literal(1),
	secrets: z.array(entrySchema).min(1),
});

export type AppSecret = z.infer<typeof appEntry>;
export type ToolingSecret = z.infer<typeof toolingEntry>;
export type SecretEntry = AppSecret | ToolingSecret;
export type SecretsManifest = {
	secrets: readonly SecretEntry[];
};

export class SecretsManifestError extends Error {
	override name = "SecretsManifestError";
}

/**
 * Parses the manifest text. Every problem is collected into one error, and none of
 * them echoes a value from the file beyond the secret's own name.
 */
export function parseSecretsManifest(source: string, file = MANIFEST_FILE): SecretsManifest {
	let data: unknown;
	try {
		data = parse(source);
	} catch {
		throw new SecretsManifestError(`${file} is not valid YAML`);
	}
	const result = manifestSchema.safeParse(data);
	if (!result.success) {
		const problems = result.error.issues.map(
			(i) => `  - ${i.path.join(".") || "(file)"}: ${i.message}`,
		);
		throw new SecretsManifestError(`${file} is invalid:\n${problems.join("\n")}`);
	}

	const { secrets } = result.data;
	const problems: string[] = [];
	const vaults = new Set<string>();
	const envs = new Set<string>();

	for (const secret of secrets) {
		const label = `"${secret.vault}"`;
		if (vaults.has(secret.vault)) problems.push(`${label} is listed twice`);
		vaults.add(secret.vault);
		if (secret.group !== "app") continue;
		if (envs.has(secret.env)) problems.push(`${label} reuses the env ${secret.env}`);
		envs.add(secret.env);
	}

	if (problems.length > 0) {
		throw new SecretsManifestError(
			`${file} is invalid:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
		);
	}
	return { secrets };
}

export function loadSecretsManifest(file = MANIFEST_FILE): SecretsManifest {
	let source: string;
	try {
		source = readFileSync(file, "utf8");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code ?? "unknown error";
		throw new SecretsManifestError(`cannot read ${file} (${code})`);
	}
	return parseSecretsManifest(source, file);
}

/** The credentials that can be configured on the Container App. */
export function appSecrets(manifest: SecretsManifest): AppSecret[] {
	return manifest.secrets.filter((s): s is AppSecret => s.group === "app");
}
