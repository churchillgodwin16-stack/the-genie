# Genie Realtime Monitor — Cloud Run setup

This deployment is intentionally manual. The monitor holds long-lived WebSocket connections, so it must not be deployed or scaled up until its secrets and billing controls are reviewed. The workflow is manual-only and does not deploy on normal pushes.

## Fixed project and proposed deployment

- Google Cloud project: `the-genie-517216`
- Proposed Cloud Run region: `us-east1` (near the Supabase project region, us-east-2)
- Service: `genie-realtime-monitor`
- Runtime: Node 22
- Request timeout: 660 seconds (11 minutes; the current maximum session is 10 minutes)
- Minimum instances: 0
- Maximum instances: 5
- Concurrency: 1
- CPU/memory: 1 vCPU / 1 GiB
- Public Cloud Run ingress is required for the browser WebSocket, but every monitor connection must carry a short-lived HMAC ticket. The billing health endpoint requires a separate signed health ticket.

The service is not deployed yet. These are prepared deployment settings, not a running service or a commitment to incur charges.

## 1. Create the Cloud Run identities and GitHub Workload Identity Federation

Open Google Cloud Console for project `the-genie-517216`, open Cloud Shell, and run this script. It creates a deployment identity restricted to this repository and the `genie-billing-foundation` branch, plus a separate runtime identity.

```bash
set -euo pipefail
PROJECT_ID="the-genie-517216"
REPO="churchillgodwin16-stack/the-genie"
BRANCH="genie-billing-foundation"
POOL="github-actions-pool"
PROVIDER="github-actions-provider"
DEPLOY_SA="genie-github-deploy"
RUNTIME_SA="genie-realtime-monitor"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com secretmanager.googleapis.com

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

gcloud iam service-accounts create "$DEPLOY_SA" --display-name="Genie GitHub deploy"
gcloud iam service-accounts create "$RUNTIME_SA" --display-name="Genie Realtime Monitor runtime"

gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --role="roles/run.admin"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --role="roles/cloudbuild.builds.editor"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --role="roles/artifactregistry.writer"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --role="roles/serviceusage.serviceUsageConsumer"
CLOUD_BUILD_SA="$PROJECT_NUMBER@cloudbuild.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$CLOUD_BUILD_SA" --role="roles/run.builder"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$CLOUD_BUILD_SA" --role="roles/artifactregistry.writer"
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA@$PROJECT_ID.iam.gserviceaccount.com" --member="serviceAccount:$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --role="roles/iam.serviceAccountUser"

gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT_ID" --location="global" --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project="$PROJECT_ID" --location="global" --workload-identity-pool="$POOL" --display-name="Genie repository branch" --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" --attribute-condition="assertion.repository == '$REPO' && assertion.ref == 'refs/heads/$BRANCH'"

gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com" --project="$PROJECT_ID" --role="roles/iam.workloadIdentityUser" --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO"

echo "PROJECT_NUMBER=$PROJECT_NUMBER"
echo "GCP_WORKLOAD_IDENTITY_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
echo "GCP_SERVICE_ACCOUNT=$DEPLOY_SA@$PROJECT_ID.iam.gserviceaccount.com"
```

Save the two printed values as GitHub repository Actions secrets:

- `GCP_WORKLOAD_IDENTITY_PROVIDER`
- `GCP_SERVICE_ACCOUNT`

Do not create or download a long-lived service-account JSON key.

## 2. Create the three runtime secrets

Create these Secret Manager secrets in the same Cloud project and add a version to each:

- `genie-supabase-service-role-key` — the service-role key from the Genie Supabase project.
- `genie-openai-api-key` — the OpenAI API key used by Genie.
- `genie-realtime-monitor-secret` — a fresh random 32-byte-or-longer secret.

Grant the runtime identity access to these three secrets only (not project-wide access):

```bash
RUNTIME_SA="genie-realtime-monitor@the-genie-517216.iam.gserviceaccount.com"
for SECRET in genie-supabase-service-role-key genie-openai-api-key genie-realtime-monitor-secret; do
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --member="serviceAccount:$RUNTIME_SA" \
    --role="roles/secretmanager.secretAccessor"
done
```

For the monitor secret, generate it once in Cloud Shell with:

```bash
openssl rand -hex 32
```

Store that exact value as the `genie-realtime-monitor-secret` Secret Manager value, and also set the same value as the Supabase Edge Function secret `GENIE_REALTIME_MONITOR_SECRET`. Keep it private; do not paste it into chat or commit it to GitHub.

The Supabase service-role key and OpenAI API key must also remain in Secret Manager only. Never put them in repository variables or source files.

## 3. Deploy manually

After the identities and secrets are ready:

1. Open the repository's **Actions** tab.
2. Select **Deploy Genie Realtime Monitor**.
3. Choose **Run workflow** on branch `genie-billing-foundation`.
4. Review the run output and copy the Cloud Run service URL.

The workflow uses the project and region above. It deploys with minimum instances zero and a bounded maximum, but active WebSocket sessions consume resources.

## 4. Connect Supabase to the deployed service

In Supabase project `cmfvslnpgzkkzwqhaagy`, add/update these Edge Function secrets:

- `GENIE_REALTIME_MONITOR_URL` = the Cloud Run base URL printed by the workflow (no `/monitor` suffix).
- `GENIE_REALTIME_MONITOR_SECRET` = the same random secret stored in Secret Manager.

The Edge Function performs an authenticated signed health check before starting a billable Realtime session. The monitor URL and secret must match.

## Safety gates

- Do not enable `wallet_enforcement_enabled` as part of deployment.
- Do not set the Realtime per-session reservation cap until measured usage and the monitor have passed a funded end-to-end test.
- No customer session should be billed until the Cloud Run monitor is deployed, its authenticated health check succeeds, and settlement evidence is verified.
- If anything fails, leave billing OFF. The deployment workflow does not change Supabase billing controls.
