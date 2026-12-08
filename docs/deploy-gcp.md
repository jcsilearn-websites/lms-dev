# Deploying JCS iLearn on Google Cloud: the runbook

For the person who deploys, with no Terraform experience assumed. Follow it top to bottom. Every step ends with **Check:**; do not go on
until it passes.

**Nothing here has been run against a real Google Cloud project.** The Terraform passes `terraform validate`, the application code has
tests against fakes, and the images are built by CI. Treat the first run on **staging** as the test of this document. Items marked
**(verify)** are the ones most likely to need a correction.

## 0. Before you start

**Before the first college**, read [post-launch.md](post-launch.md), "Launch blockers": among them, the storage and ledger checks of
section 11 have to pass on staging, and uploaded files are not scanned for malware yet.

### What the client must provide

- A **domain** and someone who can edit its DNS (for example `lms.college.in`; colleges become `<slug>.lms.college.in`).
- A **Google Cloud billing account** (a card or an invoice account) and a decision who owns it.
- An **e-mail provider account** (SendGrid recommended: its bounce feed is built) and DNS records for the sender domain
  ([email-deliverability.md](email-deliverability.md): SPF, DKIM, DMARC).
- The **names and e-mail addresses of three platform administrators** (erasure and two-factor reset need different people).
- Each college's name, short name (slug) and first administrator.
- The **legal answers** of [legal-questions.md](legal-questions.md): privacy notice, consent, learners under 18, retention periods (the
  ledger's retention is locked for good once chosen).
- A decision on **budget** (section 12) and on a database standby (`db_availability`).
- A place to keep the **offline copy of the keys** (a sealed envelope or a password manager that is not the same account).

### Words used here

- **Terraform**: a program that reads the files in `infra/terraform/` and creates what they describe. `plan` shows what would change and
  changes nothing; `apply` does it after you type `yes`. It remembers what it made in a **state** file, kept in a bucket you create once.
- **Environment**: `staging` (for trying) and `production` (for real). **Each is its own Google Cloud project.** Do the whole runbook for
  staging first, then again for production.

## 1. In the Google Cloud console (web browser)

1. Create two projects, for example `jcs-lms-staging` and `jcs-lms-prod` (console.cloud.google.com, project picker, "New project").
   Write down the **project id** (it may differ from the name).
2. Link a billing account to each (Billing, "Link a billing account").
3. Billing, "Budgets & alerts": create a budget per project with e-mail alerts at 50 %, 90 % and 100 %.
4. Use your own account with the **Owner** role, protected by two-step verification. Do not create service-account keys.

**Check:** both projects show "Billing enabled".

## 2. Open Cloud Shell

Click the `>_` icon at the top of the console. It is a Linux terminal in the browser that already has `gcloud`, `terraform`, `docker` and
`git`. Run all commands there.

```bash
git clone https://github.com/<owner>/<repository>.git lms && cd lms
export PROJECT=jcs-lms-staging          # the project id
export REGION=asia-south1
export DOMAIN=staging.example.in        # the base domain of THIS environment
gcloud config set project $PROJECT
terraform version                       # 1.9 or newer (verify; update Cloud Shell's if older)
```

**Check:** `gcloud config get-value project` prints your project id. Cloud Shell forgets `export` lines when it restarts: run them again.

## 3. One-time preparation of the project

```bash
gcloud services enable serviceusage.googleapis.com cloudresourcemanager.googleapis.com transcoder.googleapis.com storage.googleapis.com
# the state bucket (versioned, so a bad state can be recovered)
gcloud storage buckets create gs://$PROJECT-tfstate --location=$REGION --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update gs://$PROJECT-tfstate --versioning
# the Transcoder's own service account, which reads and writes the video bucket
gcloud beta services identity create --service=transcoder.googleapis.com
export NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud projects add-iam-policy-binding $PROJECT \
  --member=serviceAccount:service-$NUMBER@gcp-sa-transcoder.iam.gserviceaccount.com --role=roles/transcoder.serviceAgent
```

**Check:** `gcloud storage ls` lists `gs://<project>-tfstate/`.

## 4. First apply: everything that does not need images or secrets

```bash
cd infra/terraform
cp terraform.tfvars.example staging.tfvars      # production.tfvars for production
nano staging.tfvars                             # fill in; keep deploy_services = false
terraform init -backend-config="bucket=$PROJECT-tfstate"
terraform plan  -var-file=staging.tfvars        # read it: it should only ADD things
terraform apply -var-file=staging.tfvars        # type yes. Cloud SQL takes 10-20 minutes
terraform output
```

In `staging.tfvars`: `github_repository` is `owner/name`; `github_environment` is `staging` (or `production`); for staging set
`db_tier = "db-custom-1-3840"` to save money. When you later switch to the other project, run `terraform init -reconfigure
-backend-config="bucket=<that project>-tfstate"` first, or you would change the wrong environment.

**Check:** `terraform output` shows `load_balancer_ip`, `certificate_dns_record`, `database_host`, `image_repository`,
`workload_identity_provider` and `deployer_service_account`.

If `apply` fails because an API "has not been used" or a permission is not ready, wait two minutes and run it again: it continues where it
stopped.

## 5. DNS (at the client's DNS provider)

Add, using the outputs:

| Type  | Name                             | Value                            |
| ----- | -------------------------------- | -------------------------------- |
| CNAME | name of `certificate_dns_record` | data of `certificate_dns_record` |
| A     | `<DOMAIN>`                       | `load_balancer_ip`               |
| A     | `*.<DOMAIN>`                     | `load_balancer_ip`               |

Keep the CNAME for ever: the certificate renews through it.

**Check:** `dig +short anything.$DOMAIN` prints the IP; within an hour
`gcloud certificate-manager certificates describe lms-wildcard --format='value(managed.state)'` prints `ACTIVE`.

## 6. The database owner

```bash
export DB_HOST=$(terraform output -raw database_host)
export OWNER_PW=$(openssl rand -base64 36 | tr -d '=+/' | cut -c1-40)
export APP_PW=$(openssl rand -base64 36 | tr -d '=+/' | cut -c1-40)
gcloud sql users create lms_owner --instance=lms-pg17 --password="$OWNER_PW"
gcloud sql instances describe lms-pg17 --format='value(settings.databaseFlags)'     # jit=off and timezone=UTC
gcloud sql ssl server-ca-certs list --instance=lms-pg17 --format='value(cert)' > /tmp/server-ca.pem
```

`lms_owner` runs migrations; the application signs in as `lms_app`, which the first migration creates. Use the **same owner name in every
environment** (restores depend on it).

**Check:** `grep -c 'BEGIN CERTIFICATE' /tmp/server-ca.pem` prints 1 or more.

## 7. Secrets

Terraform made empty entries. A secret's value is added once, as a "version":

```bash
put() { printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=-; }
random() { openssl rand -base64 48 | tr -d '\n'; }

put DATABASE_URL          "postgresql://lms_owner:$OWNER_PW@$DB_HOST:5432/lms"
put DATABASE_APP_URL      "postgresql://lms_app:$APP_PW@$DB_HOST:5432/lms"
put LMS_APP_PASSWORD      "$APP_PW"
gcloud secrets versions add DB_SSL_CA --data-file=/tmp/server-ca.pem
put SIGNING_KEYS          "k1:$(random)"
put SUPPRESSION_HASH_KEYS "k1:$(random)"
put MFA_ENCRYPTION_KEYS   "k1:$(random)"
export CDN_KEY=$(head -c 16 /dev/urandom | base64 | tr '+/' '-_')
put VIDEO_CDN_KEY         "$CDN_KEY"
put SMTP_USER             "apikey"                       # SendGrid: literally the word apikey
read -rs SMTP_PW && put SMTP_PASSWORD "$SMTP_PW"         # paste the provider's key, press Enter
```

**Keep a sealed offline copy** of `SIGNING_KEYS`, `SUPPRESSION_HASH_KEYS` and `MFA_ENCRYPTION_KEYS` (print them with
`gcloud secrets versions access latest --secret=NAME`), stored apart from the database backups. Losing `MFA_ENCRYPTION_KEYS` locks every
administrator out; losing `SUPPRESSION_HASH_KEYS` cannot be repaired.

### What each secret is

| Secret                                                                                               | What it is                                                              | How to generate                   | Needed               |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------- | -------------------- |
| `DATABASE_URL`                                                                                       | owner connection: migrations and operator commands only                 | as above                          | yes                  |
| `DATABASE_APP_URL`                                                                                   | the application's connection (`lms_app`, row-level security applies)    | as above                          | yes                  |
| `LMS_APP_PASSWORD`                                                                                   | the password inside `DATABASE_APP_URL`; migrations set it on the role   | 40 URL-safe characters            | yes                  |
| `DB_SSL_CA`                                                                                          | certificate authority of the database (not secret, delivered as a file) | step 6                            | yes                  |
| `SIGNING_KEYS`                                                                                       | signs links and receipts; `kid:secret`, rotation in key-rotation.md     | `k1:` + `openssl rand -base64 48` | yes                  |
| `SUPPRESSION_HASH_KEYS`                                                                              | hashes the e-mail address of erased people                              | same form, its own value          | yes                  |
| `MFA_ENCRYPTION_KEYS`                                                                                | encrypts two-factor secrets and recovery codes                          | same form, its own value          | yes                  |
| `VIDEO_CDN_KEY`                                                                                      | signs the video playback cookie; the CDN holds the same value           | 16 random bytes, URL-safe base64  | yes                  |
| `SMTP_USER`                                                                                          | mail relay user                                                         | from the provider                 | yes                  |
| `SMTP_PASSWORD`                                                                                      | mail relay password or API key                                          | from the provider                 | yes                  |
| `ADMIN_PASSWORD`                                                                                     | temporary: only while creating a platform administrator (step 10)       | the person's first password       | step 10 only         |
| `METRICS_TOKEN`                                                                                      | bearer token of `/metrics`                                              | `openssl rand -base64 48`         | only with monitoring |
| `SENDGRID_API_KEY`                                                                                   | only with `EMAIL_PROVIDER=sendgrid` (this setup uses SMTP)              | from SendGrid                     | no                   |
| `STORAGE_SIGNING_SECRET`, `VIDEO_SIGNING_SECRET`, `NOTIFY_SIGNING_SECRET`, `DEADLINE_RECEIPT_SECRET` | single-purpose keys that `SIGNING_KEYS` replaces                        | `openssl rand -base64 48`         | no                   |

To mount one of the optional secrets, add its name to `optional_secrets` in the tfvars file **after** it has a value.

**Check:** `gcloud secrets versions list SIGNING_KEYS` shows version 1 enabled (and the same for each "yes" row).

## 8. The video CDN key

```bash
printf '%s' "$CDN_KEY" > /tmp/cdn.key
gcloud compute backend-buckets add-signed-url-key lms-video --key-name=k1 --key-file=/tmp/cdn.key
rm /tmp/cdn.key
```

Set `video_cdn_key_added = true` in the tfvars file, then `terraform apply -var-file=staging.tfvars`. This lets Cloud CDN's own account
read the private video bucket.

**Check:** `gcloud compute backend-buckets describe lms-video --format='value(cdnPolicy.signedUrlKeyNames)'` prints `k1`.

## 9. First deploy

Build the four images in Cloud Shell (later releases are built by GitHub):

```bash
cd ~/lms
export TAG=$(git rev-parse HEAD)
export REPO=$(cd infra/terraform && terraform output -raw image_repository)
gcloud auth configure-docker $REGION-docker.pkg.dev --quiet
for t in api worker migrate; do
  docker build -f infra/docker/backend.Dockerfile --target $t -t $REPO/$t:$TAG . && docker push $REPO/$t:$TAG
done
docker build -f infra/docker/frontend.Dockerfile --build-arg BUILD_ID=$TAG -t $REPO/web:$TAG . && docker push $REPO/web:$TAG
```

In the tfvars file set `deploy_services = true` and the four `images` (with `:$TAG`). Then create the migration job **alone**, migrate,
and only then create the rest (the API does not start against an empty database):

```bash
cd infra/terraform
terraform apply -var-file=staging.tfvars -target='google_cloud_run_v2_job.migrate[0]'
gcloud run jobs execute lms-migrate --region $REGION --wait
terraform apply -var-file=staging.tfvars
cd ~/lms && bash infra/smoke.sh https://admin.$DOMAIN
```

(Terraform warns that `-target` is unusual. Here it is intended.)

**Check:** the job succeeds (`gcloud run jobs executions list --job lms-migrate --region $REGION`), and `smoke.sh` ends with
"smoke checks passed". A new load balancer can take 15 minutes before it answers.

If the migration fails with `ERR_TLS_CERT_ALTNAME_INVALID` or "host not found", the database name does not resolve or does not match the
certificate **(verify)**: compare `gcloud sql instances describe lms-pg17 --format='value(dnsName)'` with the host in `DATABASE_URL`.

## 10. First platform administrators (at least three)

Once per person:

```bash
read -rs PW && printf '%s' "$PW" | gcloud secrets versions add ADMIN_PASSWORD --data-file=-      # at least 12 characters
gcloud run jobs update lms-migrate --region $REGION --update-secrets=ADMIN_PASSWORD=ADMIN_PASSWORD:latest
gcloud run jobs execute lms-migrate --region $REGION --wait --args=src/cli/create-platform-admin.ts,--email,person@jcs.example
```

Afterwards remove it:

```bash
gcloud run jobs update lms-migrate --region $REGION --remove-secrets=ADMIN_PASSWORD
for v in $(gcloud secrets versions list ADMIN_PASSWORD --filter='state=enabled' --format='value(name)'); do
  gcloud secrets versions destroy $v --secret=ADMIN_PASSWORD --quiet; done
```

Each person then signs in at `https://admin.<DOMAIN>`, sets up two-step sign-in ([mfa-runbook.md](mfa-runbook.md)) and changes the
password.

**Check:** all three can sign in. Create a test college from the admin area; its invite e-mail arrives.

## 11. Checks that only the real deployment can answer

### `TRUST_PROXY_HOPS` (do not skip)

The value is **2**, and this is why. A request reaches the API through the external Application Load Balancer, which appends **two**
entries to `X-Forwarded-For`: the client's address and then its own. The API trusts exactly that many entries from the right, so it reads
the client's address and ignores anything the client wrote further left. With 1, every user would appear as the load balancer and be rate
limited together; with 3, a client could choose its own address. It is only safe because Cloud Run accepts traffic **from the load
balancer only** (`ingress` in `run.tf`): on a direct call there would be one proxy fewer.

Prove it: send a failed sign-in with a made-up address, then look at the platform audit log.

```bash
curl -s https://admin.$DOMAIN/api/auth/login -H "Origin: https://admin.$DOMAIN" -H 'X-Requested-With: lms' \
  -H 'content-type: application/json' -H 'X-Forwarded-For: 203.0.113.99' -d '{"email":"<an admin>","password":"wrong-password-here"}'
curl -s https://ifconfig.me; echo        # your real address
```

**Check:** the audit entry of that failure records **your real address**, not `203.0.113.99` and not a Google address. Also
`curl https://lms-api-<number>.<region>.run.app/health/live` must **not** answer (404 / 403).

### E-mail and bounces

[email-deliverability.md](email-deliverability.md) section 6. With SendGrid: configure the signed event webhook, put its public key in
`sendgrid_webhook_public_key`, apply.

### Video **(verify: first real use of the adapter)**

As an instructor in a test course: upload an MP4 of at least 5 seconds (MP4 or MOV; other formats are refused). Then:

1. `gcloud transcoder jobs list --location=$REGION` shows one job, which ends `SUCCEEDED`; the lesson turns "ready".
2. It plays, with a poster, and seeking works. Add captions; they show.
3. In the browser's network tab the video requests go to `/video/...` and answer 200 with a `Cloud-CDN-Cookie` cookie sent.
4. In a private window (no cookie), the same segment URL answers **403**, also right after it was just watched.
5. Upload a phone recording held upright: it is not rotated or stretched.

### Files and the erasure ledger **(verify: first real use of both drivers)**

**1. The automated check, against a real bucket.** In Cloud Shell, in the repository, with a THROWAWAY bucket (never the ledger bucket:
it keeps what is written):

```bash
export T=gs://$PROJECT-gcs-test
export SIGNER=lms-api@$PROJECT.iam.gserviceaccount.com
gcloud storage buckets create $T --location=$REGION --uniform-bucket-level-access --public-access-prevention
# the same CORS rule as the files bucket
echo '[{"origin":["*"],"method":["GET","HEAD","PUT"],"responseHeader":["content-type","content-length","content-disposition","x-goog-content-length-range"],"maxAgeSeconds":60}]' > /tmp/cors.json
gcloud storage buckets update $T --cors-file=/tmp/cors.json
# the URLs are signed as the API's account, so that account needs the bucket, and you need to be allowed to sign as it
gcloud storage buckets add-iam-policy-binding $T --member=serviceAccount:$SIGNER --role=roles/storage.objectAdmin
gcloud iam service-accounts add-iam-policy-binding $SIGNER --member=user:$(gcloud config get-value account) --role=roles/iam.serviceAccountTokenCreator
nvm install 24 && corepack enable && pnpm install --frozen-lockfile --filter @lms/backend
sleep 120   # new permissions take a moment
GCS_TEST_BUCKET=$PROJECT-gcs-test GCS_TEST_SIGNER=$SIGNER GCS_TEST_TOKEN=$(gcloud auth print-access-token) \
  GCS_TEST_ORIGIN=https://admin.$DOMAIN pnpm --filter @lms/backend exec vitest run --project unit gcs.real
```

**Check: a pass is `Test Files 1 passed` and `Tests 10 passed`, with nothing skipped and nothing failed.** "10 skipped" means
`GCS_TEST_BUCKET` was not set and proves nothing. Then clean up:

```bash
gcloud storage rm --recursive $T
gcloud iam service-accounts remove-iam-policy-binding $SIGNER --member=user:$(gcloud config get-value account) --role=roles/iam.serviceAccountTokenCreator
```

**2. In the browser**, in a test college: upload a PDF to a course, open it and download it; add a picture to a quiz question and see it;
hand in a file as a learner and preview it as the instructor; request "Download my data" and download the archive.
**Check:** the requests go to `storage.googleapis.com` and succeed, and the browser console shows no CORS and no CSP error.

**3. The ledger's permissions** (you need Token Creator on `lms-worker` to impersonate it; remove it afterwards):

```bash
export L=gs://$PROJECT-erasure-ledger
gcloud storage ls $L --impersonate-service-account=lms-worker@$PROJECT.iam.gserviceaccount.com        # must FAIL with 403
echo probe | gcloud storage cp - $L/probe/1 --impersonate-service-account=lms-worker@$PROJECT.iam.gserviceaccount.com   # succeeds
gcloud storage rm $L/probe/1                                                                          # must FAIL: retention policy
```

On a staging bucket the probe stays for the whole retention period (it is outside `erasures/`, so nothing reads it): **do not run the
second and third command in production.** Set a short `ledger_retention_days` for staging.

**4. The ledger itself.** Approve the erasure of a test member; after the 7 days of grace `gcloud storage ls $L/erasures/` shows one
object for it, whose content is ids and a time only. Then `gcloud run jobs execute lms-reapply-erasures --region $REGION --wait`.
**Check:** it succeeds and its log says `erased again 0, already erased 1`.

### The service worker

Releases are built with `VITE_SERVICE_WORKER=off`. To try it: set the repository variable to `on`, deploy staging, then deploy a second
release over it, and try the kill switch (ADR 0025). Only then promote such a release.

## 12. GitHub pipeline

In the repository's Settings:

1. Environments: create `staging` and `production`. In each, **Variables**: `PROJECT_ID`, `REGION`, `DOMAIN`, `WIF_PROVIDER` (output
   `workload_identity_provider`), `DEPLOYER_SA` (output `deployer_service_account`). Restrict both to the `main` branch.
2. If your plan offers "Required reviewers" (public repository, or GitHub Enterprise), add them to `production`.
3. Repository variables: `STAGING_IMAGE_REPOSITORY` (staging's `image_repository`), `VITE_SERVICE_WORKER=off`, and last
   `DEPLOY_ENABLED=true`.
4. In **staging's** tfvars set `promotion_reader` to production's `deployer_service_account` and apply to staging, so production can copy
   images.

How it behaves: every green CI run on `main` deploys to **staging** by itself. **Production** is deployed only by a person: Actions,
"Deploy", "Run workflow", target `production`, paste the commit id that staging runs. No keys are stored anywhere.

**Dry run** (no cloud account needed, nothing is pushed or deployed: it builds the four images of a commit and checks the deploy
scripts): `gh workflow run deploy.yml -f target=staging -f commit=<full commit id> -f dry_run=true`.

**Check:** run it once for staging; then once for production. Who may press the button is who has write access to the repository: keep that
list short.

## 13. Roll back

**Application (minutes).** Actions, "Deploy", "Run workflow": the target, the **previous commit id**, and tick `rollback`. Nothing is
built and nothing is migrated. Without GitHub, in Cloud Shell:

```bash
PROJECT=$PROJECT REGION=$REGION TAG=<previous commit> MIGRATE=false bash infra/deploy.sh
# or, faster, point traffic at an earlier revision (the deploy log prints them):
gcloud run revisions list --service lms-api --region $REGION
gcloud run services update-traffic lms-api --region $REGION --to-revisions=<revision>=100
```

Do it for `lms-api`, `lms-worker` and `lms-web`.

**Database.** Migrations are forward-only and written so that the previous release still runs on the newer schema; **do not try to undo
one**. If data was damaged, restore to a moment before (section 14) and copy back what is needed. If a release's migration failed, the
deploy stopped before the services changed: fix with a new migration.

**Check:** `bash infra/smoke.sh https://admin.$DOMAIN`.

## 14. Restore drill on Cloud SQL (before launch, then every quarter)

Background: [backup-and-restore.md](backup-and-restore.md). Terraform already turns on daily backups and point-in-time recovery (7 days).
The drill restores into a **new** instance and never touches the live one. Do it on staging first. Note the time each part takes.

```bash
export AT=$(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%SZ)
gcloud sql instances clone lms-pg17 lms-drill --point-in-time "$AT"
export IP=$(gcloud sql instances describe lms-drill --format='value(ipAddresses[0].ipAddress)')
export NAME=$(gcloud sql instances describe lms-drill --format='value(dnsName)')
# the clone has its own DNS name: make it resolve inside the network
gcloud dns managed-zones create lms-drill --dns-name="$NAME" --visibility=private --networks=lms --description="restore drill"
gcloud dns record-sets create "$NAME" --zone=lms-drill --type=A --ttl=60 --rrdatas="$IP"
# temporary secrets that point at the clone
get() { gcloud secrets versions access latest --secret="$1"; }
for s in DATABASE_URL DATABASE_APP_URL; do
  get $s | sed "s/@[^:\/]*:5432/@${NAME%.}:5432/" | gcloud secrets create DRILL_$s --data-file=-
  gcloud secrets add-iam-policy-binding DRILL_$s --role=roles/secretmanager.secretAccessor \
    --member=serviceAccount:lms-migrate@$PROJECT.iam.gserviceaccount.com
done
gcloud run jobs create lms-drill --region $REGION --image $REPO/migrate:$TAG --max-retries=0 \
  --service-account=lms-migrate@$PROJECT.iam.gserviceaccount.com --network=lms --subnet=lms-run --vpc-egress=private-ranges-only \
  --set-env-vars=NODE_ENV=production,DB_SSL=verify-full,DB_SSL_CA=/secrets/db/server-ca.pem,APP_BASE_DOMAIN=$DOMAIN \
  --set-secrets=DATABASE_URL=DRILL_DATABASE_URL:latest,DATABASE_APP_URL=DRILL_DATABASE_APP_URL:latest,LMS_APP_PASSWORD=LMS_APP_PASSWORD:latest,/secrets/db/server-ca.pem=DB_SSL_CA:latest
# 1. the application role: repaired and proven by a real sign-in
gcloud run jobs execute lms-drill --region $REGION --wait --args=../scripts/backup/verify-roles.mjs,--fix
# 2. migrations (a no-op when the clone is as new as the code)
gcloud run jobs execute lms-drill --region $REGION --wait
```

**Check:** both executions succeed, and the logs of the first say the role, its settings and its sign-in are right.

3. The erasure ledger, re-applied to the clone. The job `lms-reapply-erasures` runs under the only identity that may read the ledger;
   for the drill, make a copy of it that points at the clone **(verify)**:

```bash
gcloud secrets add-iam-policy-binding DRILL_DATABASE_APP_URL --role=roles/secretmanager.secretAccessor \
  --member=serviceAccount:lms-ledger-reader@$PROJECT.iam.gserviceaccount.com
gcloud run jobs describe lms-reapply-erasures --region $REGION --format export | sed 's/name: lms-reapply-erasures/name: lms-drill-reapply/' > /tmp/job.yaml
gcloud run jobs replace /tmp/job.yaml --region $REGION
gcloud run jobs update lms-drill-reapply --region $REGION --update-secrets=DATABASE_APP_URL=DRILL_DATABASE_APP_URL:latest
gcloud run jobs execute lms-drill-reapply --region $REGION --wait
gcloud run jobs delete lms-drill-reapply --region $REGION --quiet
```

**Check:** it succeeds; the log counts the ledger's entries. After a REAL restore, point the secrets at the restored instance first and
run `gcloud run jobs execute lms-reapply-erasures --region $REGION --wait` **before the application takes traffic**; exit code 2 means
run it again.

For a real recovery you would now point the secrets `DATABASE_URL` and `DATABASE_APP_URL` at the restored instance (new versions), deploy
a new revision, and check the health pages. After a drill, remove everything:

```bash
gcloud run jobs delete lms-drill --region $REGION --quiet
gcloud secrets delete DRILL_DATABASE_URL --quiet; gcloud secrets delete DRILL_DATABASE_APP_URL --quiet
gcloud dns record-sets delete "$NAME" --zone=lms-drill --type=A; gcloud dns managed-zones delete lms-drill
gcloud sql instances patch lms-drill --no-deletion-protection --quiet
gcloud sql instances delete lms-drill --quiet
```

## 15. The erasure ledger's retention lock

Terraform creates the ledger bucket with versioning and a retention policy (7 years by default), **unlocked**. Locking is
**irreversible**: objects cannot be deleted for the whole period and the period cannot be shortened. After counsel agreed the period, set
`ledger_retention_days` and `ledger_retention_locked = true` in production only, and apply.
**(verify)** that the apply accepts versioning together with the retention policy; if it refuses, keep the retention policy and raise it
with the developer.

## 16. Monthly cost estimate (5,000 learners)

US dollars per month, before tax (India: GST 18 % on top), **estimated from list prices, not from a bill or the pricing calculator**.
Check each line in the Google Cloud Pricing Calculator for `asia-south1` before quoting a client.

| Assumption                                                       | Low                      | Likely                  | High                   |
| ---------------------------------------------------------------- | ------------------------ | ----------------------- | ---------------------- |
| video watched per learner per month                              | 4 h                      | 8 h                     | 15 h                   |
| GB per viewing hour ([video-cost-model.md](video-cost-model.md)) | 0.05 (slides)            | 0.2                     | 0.4 (much motion)      |
| new lecture hours uploaded per month                             | 20                       | 60                      | 200                    |
| database                                                         | 2 vCPU, 7.5 GB, one zone | 2 vCPU, 7.5 GB, standby | 4 vCPU, 15 GB, standby |
| course files stored                                              | 200 GB                   | 1 TB                    | 3 TB                   |
| e-mails per month                                                | 50,000                   | 200,000                 | 500,000                |

| Cost line                                              | Low     | Likely    | High      |
| ------------------------------------------------------ | ------- | --------- | --------- |
| Cloud SQL (instance, disk, backups, logs)              | 140     | 280       | 550       |
| Cloud Run (API, worker always on, web)                 | 100     | 170       | 400       |
| Load balancer and static address                       | 25      | 40        | 100       |
| Video delivery (Cloud CDN, about $0.09 per GB)         | 90      | 750       | 2,700     |
| Transcoding (about $3.9 per lecture hour, three sizes) | 80      | 240       | 780       |
| Storage (video, files, images, ledger) and downloads   | 20      | 70        | 250       |
| Logs, secrets, DNS, certificate, registry              | 15      | 35        | 100       |
| E-mail provider (outside Google)                       | 20      | 90        | 250       |
| Staging environment                                    | 110     | 150       | 250       |
| **Total**                                              | **600** | **1,825** | **5,400** |

Video dominates and swings the most: measure two weeks of real use before promising a price. Cloud CDN's price in India should be compared
with a dedicated video service. Capacity is **not measured** either: the instance sizes are starting points until the load test
([load-testing.md](load-testing.md)) has run on staging.

Price sources used: [Transcoder pricing](https://cloud.google.com/transcoder/pricing), [Cloud CDN](https://cloud.google.com/cdn),
[Cloud SQL pricing](https://cloud.google.com/sql/pricing).
