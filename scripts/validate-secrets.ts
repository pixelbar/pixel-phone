/** `just validate-secrets`: checks infra/secrets.manifest.yaml and lists the secrets. No Azure, no values. */
import { loadSecretsManifest, SecretsManifestError } from "./secrets-manifest.ts";

try {
	const { secrets } = loadSecretsManifest();
	for (const s of secrets) {
		const env = s.group === "app" ? s.env : "(file)";
		process.stdout.write(`${s.vault.padEnd(22)} ${env.padEnd(22)} ${s.group}\n`);
	}
	process.stdout.write(`${secrets.length} secrets.\n`);
} catch (error) {
	if (error instanceof SecretsManifestError) {
		process.stderr.write(`${error.message}\n`);
		process.exit(1);
	}
	throw error;
}
