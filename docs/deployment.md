# Deployment

How to run GameWeld on a server, how the demonstration instance at gameweld.eu is set up in
general terms, and how its sample data and continuous deployment work. Host addresses, logins,
and service names of gameweld.eu are kept out of this repository.

## What an instance needs

- The image `ghcr.io/tosiabunio/gameweld`, published from every green build of `main` as
  `sha-<commit>` and `latest`. There is no tagged release yet.
- PostgreSQL (17 is what CI and gameweld.eu use).
- A persistent volume for attachments.
- A reverse proxy with HTTPS in front of it. Claude Code installs the GameWeld plugin only over
  HTTPS ([api.md](api.md)).

Migrations run when the application starts.

### The user the application runs as

The application runs as the unprivileged user `node` (uid 1000), not as root. Its own files in
the image belong to root, so it can read its code and not change it; it writes only to the
attachments volume and to `/tmp`.

The container itself starts as root, for one thing: a volume made by an earlier image, or filled
by a restore from backup, holds files that belong to root. Its entrypoint gives whatever in
`ATTACHMENTS_DIR` is not `node`'s to `node`, and then gives up root for good. An upgrade from an
image that ran as root therefore needs nothing done to the volume.

A platform that forbids containers that start as root can start it as uid 1000 itself
(`docker run --user 1000:1000`, or the equivalent). Nothing is changed on the volume then, so
make it writable by that user first: `chown -R 1000:1000` on its files.

`docker exec` into the container is root, as before, which is what the admin recovery commands
([google-sign-in.md](google-sign-in.md)) are run as.

## Environment

For a team, with sign-in by Google and invitations ([google-sign-in.md](google-sign-in.md)):

```sh
APP_ENV=production
DATABASE_URL=postgres://gameweld:<password>@<database host>:5432/gameweld
PORT=3000
WEB_DIST=/app/apps/web/dist
ATTACHMENTS_DIR=/data/attachments
PUBLIC_URL=https://gameweld.example.com
GOOGLE_CLIENT_ID=…
GOOGLE_CLIENT_SECRET=…
INITIAL_ADMIN_EMAIL=you@example.com
```

For a demonstration instance like gameweld.eu, with the persona sign-in and the Demo project:

```sh
APP_ENV=local        # keeps the demo personas; production mode refuses them
AUTH_MOCK=true
SEED_DEMO=true       # seeds the demo project when the database is empty
DATABASE_URL=postgres://gameweld:<password>@<database host>:5432/gameweld
PORT=3000
WEB_DIST=/app/apps/web/dist
ATTACHMENTS_DIR=/data/attachments
```

**Such an instance is open:** anyone who reaches it can sign in as any persona, including a Game
Director. To close it, follow [google-sign-in.md](google-sign-in.md): set `APP_ENV=production`,
the Google settings, and `PUBLIC_URL`, and drop `AUTH_MOCK` and `SEED_DEMO`.

### The demo beside teams

One instance can hold both: the open demo, and teams who sign in with Google and see only their
own projects. Add the Google settings from [google-sign-in.md](google-sign-in.md) to the
demonstration environment, and let only admins start team projects:

```sh
PUBLIC_URL=https://gameweld.example.com
GOOGLE_CLIENT_ID=…
GOOGLE_CLIENT_SECRET=…
INITIAL_ADMIN_EMAIL=you@example.com
PROJECT_CREATORS=admins   # only admins start team projects; the default is everyone signed in
```

The sign-in page then offers Google above the personas. The two never mix:

- **A project a persona creates is a demo project,** as are the seeded ones. It takes only
  personas as members, so nobody gets into the instance through an invitation from the demo.
- **A team project never takes a persona,** so no visitor can see into it. Its members see each
  other in the member picker, and nobody else.
- **Admins may do everything:** they see every project in their list and manage it with a Game
  Director's rights, member or not. **Administration** (in the header) lists everyone with an
  account and their projects. There an admin invites people, or gives those with an account:
  - **Admin**: may do everything;
  - **Game Director**: may create projects of their own, and lead them;
  - **Observer** of the team projects the admin ticks: reads their Backlog, Workboard, and
    Overview and changes nothing, such as a teacher following student groups. **Remove** beside
    a project ends it.

  Someone who has not signed in yet is invited, and gets it at their first sign-in with Google;
  pending invitations are listed there and can be cancelled.
- **The admin can also start a team project for its Game Director:** **New project**, with the
  director's address. They are added, or invited if they have not signed in yet, and the admin
  does not join the project. The director then invites the team (**Project settings →
  Members**), as Game Directors, Developers, Testers, or Observers, who only read the Backlog,
  the Workboard, and the Overview. Leaving the address empty makes the admin its Game Director
  instead.
- **No persona is an admin,** so the account with `INITIAL_ADMIN_EMAIL` becomes one at its first
  sign-in.
- **A demo reset** (below) replaces the demo projects and the personas, and nothing else.

Session cookies are marked `Secure` whenever `PUBLIC_URL` is HTTPS.

### What the open demo may use

Anyone may be a persona, so the demo has limits that a team's members do not meet:

```sh
TRUSTED_PROXIES=            # comma-separated proxy IPs or CIDRs, empty by default
RATE_LIMIT_PER_MINUTE=1200  # requests a minute from one address; 0: no limit
DEMO_STORAGE_MB=1024        # room for the attachments of all demo projects; 0: no limit
```

- **Requests** are counted by address for visitors who are not signed in and for personas. An
  upload, a Trello import, and a persona sign-in each count as twenty. Over the limit the answer
  is 429 with `Retry-After`. Members of teams are not counted, nor are requests from the server
  itself, such as the scripts of a demo reset. The default leaves room for a class trying the
  demo from one school address. By default Fastify uses the socket peer. Set `TRUSTED_PROXIES`
  to the addresses of the actual reverse proxies as seen by the app. For example, use
  `TRUSTED_PROXIES=127.0.0.1,::1` only when the proxy connects over loopback. With Docker,
  check the source address inside the container. Restrict direct access to the app port.
  Have the edge proxy overwrite client-supplied forwarding headers with the client address.
  Verify that two client addresses receive separate limits and that a forged
  `X-Forwarded-For` from an untrusted peer has no effect.
- **Request logs** use the route template, request ID, method and status. Configure proxy
  access logs to omit the query string, request line, cookies, authorization and redirect
  headers. If the proxy cannot omit sensitive fields, disable access logging for those routes.
  Verify with synthetic callback and search parameters in both logs before enabling traffic.
- **Storage** counts demo originals plus pending reservations. The app reserves space in blocks
  before writing to disk. Uploads exceeding the remaining space receive 413. Team uploads
  are independent. Allow additional space for previews and filesystem overhead.
- **A Trello import** into a demo project takes a board of up to 500 cards.
- **`RESET_DATABASE=true` is refused** when a sign-in provider is configured: such an instance
  may hold teams' work, and a reset would take it with the demo.

### Headers

Every answer tells the browser to take its type as given (`X-Content-Type-Options`), to show
the application in no frame, to send no referrer to other sites, and to load scripts only from
the instance (`Content-Security-Policy`). Where `PUBLIC_URL` is HTTPS, or in production mode, it
also sends `Strict-Transport-Security` for a year, so serve the instance over HTTPS only.

Once teams keep their work on an instance, it holds data worth keeping: set up backups first, as
[backup-plan.md](backup-plan.md) describes for gameweld.eu.

## gameweld.eu

gameweld.eu shows GameWeld to prospective users through the open demo, and teams keep their
work beside it. Its database and attachments are backed up every 12 hours to Cloudflare R2
([backup-plan.md](backup-plan.md)).

It runs on a VPS under [Dokploy](https://dokploy.com), which manages the application and
database containers and HTTPS through Traefik, with the demonstration environment above. The
Dokploy panel is not exposed to the internet, and the firewall admits only SSH, HTTP, and HTTPS.

## Sample data

The demo seed creates the personas and the Demo project when there are no personas yet.
`scripts/populate-demo.mjs` then fills it out: backlog items across every lane, tasks with
assignees, board progress (a fuller scope, tasks in each column, one item accepted), comments,
and pictures drawn in the script, through the API as the demo personas. Existing items are
skipped, so it is safe to run again; a second run only gives a picture to a listed item or task
that still has none:

```sh
node scripts/populate-demo.mjs https://gameweld.eu
```

A second project, **Lanternfall**, shows GameWeld at the size of a real production: about 175
Backlog items with some 600 tasks, eight months of accepted work, more than fifty items in
Should Have, and an active Workboard. `scripts/populate-large.mjs` makes it through the API, as
the demo personas, and stops if the project exists. The API records everything as happening now,
so with `--sql` the script also writes a transaction that moves the project's times back: when
items were made and accepted, when tasks were completed, the history in that order, and no
notifications from the setup. It touches only that project's rows, and is applied to the
instance's database with `psql`:

```sh
node scripts/populate-large.mjs <instance URL> --sql lanternfall.sql
psql <database URL> -v ON_ERROR_STOP=1 -q < lanternfall.sql
```

Locally, the second step is
`docker compose exec -T db psql -U gameweld -d gameweld -v ON_ERROR_STOP=1 -q < lanternfall.sql`.

## Resetting to the sample data

Visitors change the demo, so it can go back to its sample data on a schedule. Set
`DEMO_RESET_HOURS` beside the demonstration environment above:

```sh
DEMO_RESET_HOURS=24  # back to the sample data every 24 hours
```

Resets fall on whole multiples of the interval counted from midnight UTC, whenever the
application was started: `24` is every midnight UTC, `6` is 00:00, 06:00, 12:00, and 18:00 UTC.
It must be a whole number of hours, it needs `SEED_DEMO=true` and `AUTH_MOCK=true`, and a
production configuration that sets it is refused at startup.

At each reset the application itself deletes the demo projects and the personas, with their
attachment files and pictures, seeds, runs `scripts/populate-demo.mjs` and
`scripts/populate-large.mjs` against itself, and applies Lanternfall's SQL, so the demo ends up
as the steps above leave it. Team projects and their people are not touched. It takes about ten
seconds. Meanwhile the API answers personas and persona sign-ins from outside the container
with 503 and `Retry-After`, while teams carry on; persona sessions end with the personas, so
visitors pick one again afterwards. A reset that fails is logged (`demo reset failed`), and the
next one is still attempted on time.

The sign-in page tells visitors how often the data is reset and when next, and the MCP tool
`list_projects` returns the time as `demoResetAt`, so an assistant can warn before work that
would be lost. Locally, `DEMO_RESET_HOURS=1 make up` tries it.

## Application version

The sign-in page and the header show the version from the root `package.json` at build time.
Each merge into `main` advances the patch number once. The first merge after `1.0.123` yields
`1.0.124`, then `1.0.125`. Leave the version fields alone in feature branches.
To start a new minor release line, add `"bumpMinor": true` to the root `package.json`.
The version job removes that flag when publishing and keeps the patch counter running.
For example, `1.0.167` advances to `1.1.168`, followed by `1.1.169` on the next merge.

On a push to `main`, the `version` job walks the first parents since the last change to the
root version. It counts merge commits and uses GitHub's merged PRs to recognise squash and
rebase merges. A PR with several commits counts once. Direct commits, PR checks and reruns
do not increment the version. If two merges arrive before the first bump lands, the newer
run accounts for both.

The job needs permission to read pull requests and push the two root manifests and
`changelog.json` to `main` with `GITHUB_TOKEN`.
The same workflow checks, builds and deploys that version commit. A failed build keeps its
number, so rerunning it retries the same version. Only a build still at the tip of `main`
can become `latest`. For a local build, pull the version commit before rebuilding.

### Changelog

Choose English or Polski next to the version on the sign-in page, then click the version
to read the public changelog. After signing in, use **EN** or **PL** in the top bar.
The Method page and your profile use the same language setting. The view updates in
place and keeps unsaved edits. The browser remembers the choice when storage is
available. The version in the header opens the same changelog.

The changelog opens in the interface language. Use the language switch in the dialog
header to change the notes, dates and controls in place. This choice lasts until you
close the dialog and leaves your saved language alone. Both languages are available
once the history has loaded.

Write the PR title and the `## Changes` section for users. Markdown lists and links work.
The job also recognises `## Changelog`, `## Release notes`, `## Zmiany` and `## Historia zmian`.
Put testing details under a separate `## Verification` heading. Without a changes heading,
the description before the verification section is public. HTML comments are omitted.
An empty description leaves the title, date and PR link. A merge made outside GitHub uses
the merge commit subject.

Write the title and notes in English or Polish. The version job detects their languages
separately and translates each into the other language. Readers see the language selected
in GameWeld and can switch an individual entry back to its original wording.

Write each change as a complete sentence. Put exact button names and other interface
labels in bold or quotation marks so the translator can use GameWeld's own wording.
Use inline code for commands and technical identifiers that should stay unchanged.
The translator keeps each paragraph together across emphasis and links. If a translation
loses a protected value or breaks the formatting, readers see the original title or
description for that field.

The job runs Bergamot locally on the Actions runner. It downloads the needed Firefox
translation model files from Mozilla and checks their SHA-256 digests against the pins
in `scripts/bergamot.mjs`. The model considers several alternative translations.
`scripts/changelog-terminology.mjs` applies the interface dictionary and wording rules
for both directions. No translation API key is required. Only the public title and
notes enter the translation process. The browser receives the finished text with the
changelog, without the model or any calls to a translation service.

Each release keeps its original title and body, version and merge date. A `translations`
object stores the changed fields under `pl` or `en`. You can correct these in
`changelog.json`. Future releases keep existing translations. If the translation process
fails, the job warns and publishes the originals. The next merge retries missing entries.
Rerunning the same workflow reuses the recorded snapshot, including its translations.

## Continuous deployment

The CI workflow in `.github/workflows/ci.yml` builds and tests each release before deployment.

CI uses sparse checkout to avoid transferring unrelated screenshot files. The `checks`,
`e2e` and `image` jobs omit only `visual/baselines/`. Each `visual` job fetches the
reference images for its own engine and assigned languages. Chromium uses the viewport directories directly
under `visual/baselines/`, while Firefox and WebKit have named subdirectories.
When changing snapshot paths, update the checkout patterns alongside
`visual/playwright.config.ts` and run `node --test scripts/checkout.test.mjs`.

The version and reporting jobs check out root files and `scripts/`. Versioning also
includes the Polish UI dictionary in `apps/web/src/i18n/pl/` for changelog translation
and fetches full commit history to find every merge since the last version bump.
The reports use artifacts from the browser jobs and need no local reference images.

1. `image` builds the Docker image for every change. On `main` it pushes
   `ghcr.io/tosiabunio/gameweld:sha-<commit>` using the commit selected by `version`.
2. `e2e` runs the same functional scenarios in Chromium, Firefox and WebKit. Each job has its own
   API and PostgreSQL database so changes to the demo project stay within that job.
3. `visual` compares the interface with separate reference images for each browser. Both browser
   suites run in parallel on pull requests and on `main`. A failure in one browser leaves the others running.
4. `deploy` runs on `main` after `checks`, `image` and all seven browser jobs pass. It calls
   `.github/workflows/deploy.yml` with the exact commit used for the image. Its concurrency
   group keeps the next deployment waiting until the smoke tests finish.
5. `rollout` checks that the commit is still at the tip of `main`, tags the image as `latest`
   and asks the server over SSH to deploy it through Dokploy.
6. After a successful rollout request, three independent `smoke` jobs check the public sign-in
   page in Chromium, Firefox and WebKit. A superseded commit or a skipped SSH step starts no
   production checks.

The `e2e` and `smoke` jobs use the same Playwright image as the visual tests. It includes all
three browsers and their system libraries, so the jobs can start WebKit without downloading
Ubuntu packages. CI pins the image by digest and passes it to the deployment workflow for
`smoke`. Visual CI runs directly in that container with its own PostgreSQL service.
Each worker receives the Demo project path from global setup, so only scenarios that
exercise the project list render it. Firefox and WebKit use up to four workers per job,
bounded by the CPUs available to Node. All visual CI jobs run different viewport, language
and theme combinations in parallel. One worker handles all spec files for a given
combination to avoid repeated browser launches. Each test still gets a fresh browser
context. Chromium and local `make visual` use two workers.
WebKit visual tests run in two parallel jobs, `webkit-en` and `webkit-pl`, each
with its own database, 8 variants, 232 tests and 480 reference images. The checks
job compares the matrix with Playwright's full test list. Update the coverage
counts in `scripts/playwright-image.test.mjs` when adding scenarios.
Local runs use Compose with the same base image.
The SSH rollout runs on its own runner.

The WebKit E2E job runs two groups of specs in parallel. Each group runs serially with its
own API (ports 3100 and 3101), disposable PostgreSQL database and attachment directory.
Playwright reports both groups together under `webkit`. New files run on port 3100 by default.
Use individual test durations in the job log to rebalance `secondarySpecs` in
`playwright.config.ts`. Keep tests that access the primary database or port directly on 3100.

Only `rollout` uses the following repository secrets. Without `DEPLOY_SSH_KEY` it only tags the image.

| Secret | Holds |
| --- | --- |
| `DEPLOY_SSH_KEY` | The private key of the server's `deploy` user |
| `DEPLOY_HOST` | The server's address |
| `DEPLOY_HOST_KEY` | The server's SSH host key (`ssh-ed25519 AAAA…`), pinned so the key is only ever offered to that server |

On the server, that key can do exactly one thing: its `authorized_keys` entry forces a single
deploy script with `restrict`, so it has no shell, no tunnels, and no forwarding. The script
calls Dokploy's local API, so the panel stays off the internet. The `deploy` user has no password
and no sudo.

### Browser test durations

Open the **Summary** tab of a CI run to see **Browser test durations**. The **Test step**
column measures the command that runs the suite. **Full job** also counts container
initialization, setup, build and cleanup. For split WebKit visual runs each column
spans the earliest start to the last finish of the corresponding intervals. This
includes any delay between runners starting. The timeout applies to each job
separately. The report sums the two scenario counts and compares complete pairs
with earlier single-job WebKit runs. **Runner setup and execution** lists each
runner's container startup, checkout, test and total durations separately.

Search the E2E and visual job logs for the engine and suite, such as
`Chromium visual timing`, `WebKit visual timing` or `Firefox e2e timing`.
The shell reports elapsed seconds and user and system CPU seconds for the test command.
CPU time can exceed elapsed time when several cores work in parallel. Compare the same
scenario and worker counts across samples. A higher elapsed time with similar CPU time
can indicate resource contention or waiting for I/O. It does not identify a specific cause.

| Suite | Job limit | Warning at 80% |
| --- | ---: | ---: |
| E2E | 20 min | 16 min |
| Visual | 20 min | 16 min |
| Smoke | 10 min | 8 min |

During a test command, a timer warns in the job log once the time since the first workflow
step reaches 80% of the limit. The timer starts measuring after container initialization.
The final report uses GitHub's full job timestamps and flags slow jobs even if setup failed
before the tests started. Warnings leave test results and deployment decisions unchanged.

The durations table covers the current run attempt only. A dash means timing data was unavailable
or the step was skipped. Pull requests normally show `not run` for smoke because only
successful deployments trigger production checks.

#### Comparing test durations

The **Comparison with previous main runs** table uses the same reference for pull requests
and releases. It links to up to five successful pushes to `main` from the same workflow
before the current run started. Rerunning an old pull request keeps that original cutoff.
Each reference run contributes at most one sample from its latest successful attempt.

For each suite and browser, both medians use only runs with the **same scenario count**
as the current job. The report reads the Playwright start and pass counts from the job log.
They must agree. Each scenario counts once, regardless of parallel workers or separate
stability runs. Missing or ambiguous logs exclude that measurement from comparisons.

The **Scenarios** column shows the current count. **Samples** counts matching successful jobs
with valid step and job times. **Notes** explains exclusions. Each comparison needs at least
three matching samples among the last five runs. For example, after expanding smoke from
three scenarios to four, the fourth successful run with four scenarios can be compared
with the first three. Until then, durations, trend charts and timeout warnings remain available.
A positive change means the run took longer.

The final report warns when either duration increases by **at least 30% and 30 seconds**.
For the short smoke test step the thresholds are **30% and 10 seconds**. The full smoke
job still uses 30 seconds. A single warning identifies both increases when both qualify.
If only the full job got slower, check the container and dependency setup first.

#### Browser timing trends

The **Browser timing trends** section shows the test step and full job for every suite
and browser. Read each mini chart from left to right, oldest first. Each chart has its
own scale, with the minimum and maximum in seconds next to it. A dot marks a missing
or unsuccessful measurement. A dash means there are no measurements for that series.

On pull requests, the charts use up to 20 earlier successful pushes to `main`, so they
include smoke history even when the pull request has no deployment. On `main`, the last
position belongs to the current attempt, following up to 19 earlier pushes. Only successful
job and step pairs with valid times contribute points. The comparison and slowdown
warnings still use the previous five runs, excluding the current attempt.

Use **Download HTML charts and exact times (ZIP)** in the summary and open the HTML file
inside the archive. The report works offline and remains available for 14 days. Each
suite has separate charts for the test step and the full job. Each chart compares
the three browsers on the same scale.
Charts start at the first available measurement and leave gaps between samples when
data is missing. Expand the table below each pair to see the entire window by run number.

The summary also provides a ready-to-run GitHub CLI command. For example, to download
the first attempt of a run, replace `RUN_ID` with the numeric ID from its Actions URL.

```sh
gh run download RUN_ID --repo tosiabunio/GameWeld --name browser-trends-1
```

The CLI extracts `browser-trends-1.html` into the current directory. For a rerun, use
the attempt number in the artifact name, for example `browser-trends-2`. CI downloads
the published archive with the same command and compares the extracted file byte for
byte with the original. If the new artifact is missing from the list or its ZIP returns
HTTP 404, CI retries after 2, 4, 8 and 16 seconds. Other download errors and file
mismatches fail the verification immediately. Older runs published as plain HTML still use the original
browser link.

### Post-deployment smoke tests

Each browser runs four independent scenarios against [gameweld.eu](https://gameweld.eu/).
Each starts in a fresh anonymous session and checks for HTTP 200, the GameWeld heading,
a visible version button in the viewport and a sign-in option loaded from the API. The
button text must match `v` followed by the version in the deployed commit's root `package.json`.

The public scenario clicks the version button, reads the latest PR in English and switches the open
dialog to Polish. In both languages it checks the release version, the PR link, the title
and the full visible description against the deployed commit's `changelog.json`. The comparison
uses the text readers see after Markdown formatting. A missing description or the same text
in both languages fails the check, even when the interface labels change correctly.

The navigation and offline scenarios sign in as **Devin Developer** and open **Demo project** from the project
list. The navigation scenario follows the project tabs from Backlog to Breakdown, then Workboard
and back to Backlog. It checks the active tab, the current project's URL and loaded data such as
cards, backlog links and board columns.

The offline scenario opens a backlog item, disconnects only its browser context and types a
comment without submitting it. It checks the local draft before reconnecting, the status light
and messages during the outage and recovery, and the item refresh after reconnection. It reloads
to verify recovery, clears the draft and reloads again to verify removal.

The draft recovery scenario uses **Dana Director** to access the Backlog item form. It enters
a new Must Have item in Backlog, a Code task in Breakdown and a Code card on the Workboard.
In each view it checks local storage, reloads to verify the text and recovery message, then
clears or cancels the draft and reloads to confirm removal. On the Workboard it also verifies
the selected parent item, preferring a different item from the default when available.

Each smoke job runs up to three scenarios concurrently. Each scenario gets its own browser
context, so cookies, draft storage and simulated connection loss stay isolated.
All three demo scenarios block project writes and fail if the browser attempts one. They restore
network access and sign out through the API after each attempt, even if a check fails.
If a rate limit or demo reset interrupts sign-out, the test retries it once after the
server's requested delay of up to 60 seconds.

Dokploy may briefly serve the previous image. Once the version button is visible, the test
reads the built-in version immediately. A mismatch requires a new document. The test reopens
the sign-in page after 1, 2, 2 and 3 seconds, then every 5 seconds until it sees the release
and the sign-in options. It uses that same page for the first scenario attempt.

Readiness and scenario retries share a two-minute budget. A demo interruption still uses
the longer 10, 20 and 45 second retry intervals. Each retry starts at the sign-in page,
rechecks the version and reads the project link again because a reset changes the project ID.
Look for `[smoke]` in the Actions log to separate time spent waiting for the release from
scenario retries and sign-out throttling. The smoke jobs use a sparse checkout of `smoke`,
`scripts` and the root files so they can skip the visual reference images.

If a browser still fails, the workflow fails and the other browsers finish. Download its artifact,
such as `smoke-report-webkit`, within seven days to inspect the HTML report and screenshot.
Only the public scenario records a trace, so session cookies stay out of trace files.
A failed check does not roll back the release.

To recheck production locally, check out the deployed version commit and run `make setup`
followed by `npm run test:smoke`. To check one engine, use
`npm run test:smoke -- --project=firefox`. Run all signed-in scenarios with
`npm run test:smoke -- demo.spec.ts`, the offline check with
`npm run test:smoke -- --grep "saves a draft offline"` or the three-view draft check with
`npm run test:smoke -- --grep "recovers new drafts"`. Open `playwright-report/smoke/index.html` for the
local report. These checks do not start a development server or database.
