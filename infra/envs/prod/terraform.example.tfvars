# A starting point for prod's settings. prod is applied with terraform.tfvars
# (gitignored), shared through Key Vault: `just pull prod`, edit, `just push prod`
# (docs/runbook.md#terraform-settings). None of these are secrets.

pixel_principal_id = "69f18339-4484-400e-bb3e-e51164182d72" # Pixel prod's app identity

# Add "phone.pixelbar.nl" only after its CNAME and asuid TXT records exist
# (infra/envs/prod/README.md). Applying it needs the az CLI, signed in.
custom_domains = []

# Who may run just secrets-push and just media push against prod. Find an object ID
# with: az ad user show --id <upn> --query id -o tsv
maintainer_principal_ids = {
  ninjalikescheez = "c98fe67e-0682-49d6-85cf-cc9946647392" # NinjaLikesCheez@pixelbar.nl
}
