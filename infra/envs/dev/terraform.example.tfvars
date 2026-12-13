# A starting point for dev's settings, and what CI plans dev with on pull requests.
# dev is applied with terraform.tfvars (gitignored), shared through Key Vault:
# `just pull dev`, edit, `just push dev` (docs/runbook.md#terraform-settings).
# None of these are secrets. Keep this close to dev's real settings.

pixel_principal_id = "c43a84a4-f599-405c-8010-53bff92310dd" # pixel-dev-app

# Who may run just secrets-push and just media push against dev. Find an object ID
# with: az ad user show --id <upn> --query id -o tsv
maintainer_principal_ids = {
  ninjalikescheez = "c98fe67e-0682-49d6-85cf-cc9946647392" # NinjaLikesCheez@pixelbar.nl
}
