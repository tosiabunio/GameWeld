# Running GameWeld locally

Run GameWeld on your own machine, with its sample data, to try it or to work on it. You do not need Docker knowledge; the commands below hide it. To look at it without installing anything, use the demonstration instance at [gameweld.eu](https://gameweld.eu).

## Once

1. Install Docker. On macOS, [OrbStack](https://orb.stack) or Docker Desktop provides the `docker` command.
2. Install Node.js 22.22 or newer.
3. Clone the repository (`git clone https://github.com/tosiabunio/GameWeld.git`) and open a terminal in it.

## Every time

```
make up
```

Builds the application from the current source, starts it with a PostgreSQL database, applies migrations, seeds demo data if the database is empty, and prints the URL. Open http://localhost:8090 and pick a persona on the sign-in page.

Run `make up` again after any code change to see it live. Data you entered by hand is kept.

## Other commands

| Command | What it does |
| --- | --- |
| `make down` | Stops the containers. Data is kept. |
| `make reset` | Deletes all data and starts fresh with the demo project. |
| `make logs` | Follows application logs. Press Ctrl-C to stop following. |
| `make status` | Shows whether the stack is running and the migration version. |
| `make test` | Runs the unit, integration and functional browser tests against a throwaway database. |
| `make visual` | Compares the interface with the reviewed screenshots in a separate Docker environment. |

## End-to-end tests

`make test` installs Chromium, Firefox and WebKit, builds the app and runs unit and integration tests followed by the same end-to-end scenarios in each browser. These scenarios edit the demo project. The `npm run test:e2e` command starts a fresh API on port 3100 for each browser and resets the test database between runs. Only point `TEST_DATABASE_URL` at a disposable database.

Firefox and WebKit run serially by default on a developer machine. In CI, each uses two
parallel groups with separate APIs on ports 3100 and 3101, databases and attachment directories.
Each group runs one scenario at a time. Chromium uses one group.

To reproduce CI locally, build the app and start `db-test` as shown below. Create the
second database once per fresh container, then run either browser. **Both databases are reset.**

```sh
docker compose --profile test exec -T db-test createdb -U gameweld gameweld_secondary_test
FIREFOX_TEST_DATABASE_URL=postgres://gameweld:gameweld@localhost:5433/gameweld_secondary_test \
  npm run test:e2e -- --project=firefox
WEBKIT_TEST_DATABASE_URL=postgres://gameweld:gameweld@localhost:5433/gameweld_secondary_test \
  npm run test:e2e -- --project=webkit
```

To run a single scenario file in Firefox from a fresh checkout, use the following commands.

```sh
make setup
npm run build
docker compose --profile test up -d --wait db-test
npm run test:e2e -- --project=firefox e2e/touch.spec.ts
docker compose --profile test rm --stop --force db-test
```

Omit `--project=firefox` to check the file in all three engines. Omit the filename to run all scenarios. Failure traces are in `test-results/e2e/<browser>/`. In GitHub Actions, download the failing browser's HTML report, such as `playwright-report-firefox`, within seven days.

The browser and API default to UTC. For calendar scenarios, choose a browser zone with `test.use({ timezoneId: ... })` and call `page.clock.setFixedTime` before navigation with an explicit UTC instant. Derive fixture timestamps from that same instant. Session expiry and gesture timers still use real elapsed time.

Both browser suites request reduced motion. Wait for the rendered state before measuring layout. For optimistic changes such as moving a card, register the response listener before the action and wait for the successful write before reloading. For live updates, use `openLivePage` to establish the event stream before another user makes changes. Use `--repeat-each=3` with a focused Playwright test to check for races.

The phone scenario uses Chromium's native touch input. In Firefox and WebKit it sends touch events for swipes, holds and drags and uses Playwright's `tap()` for taps. It verifies how the app handles gestures, including the saved card order. It does not measure native scrolling on a physical phone.

## Visual regression tests

Run `make visual` to compare screenshots in Chromium, Firefox and WebKit. Docker builds the app from the working tree and starts a temporary database with sample data. The first run downloads the same Linux AMD64 Playwright image that CI uses. No local database or sign-in is needed. The WebKit tests use Playwright's Linux build of the engine. They do not run Safari on Apple devices.

Playwright checks **320 × 640**, **390 × 844**, **768 × 1024** and **1366 × 850** in English and Polish, each in light and dark mode. Each engine has 16 combinations with 60 reference images each. One full run across all three engines executes 1,392 tests and compares 2,880 images. Each browser uses its own references so differences in native controls and text rendering are expected.

Import `test` from `visual/helpers.ts` for every visual scenario. The shared fixture fixes the browser clock at noon UTC on 15 January 2026. The task and label picker scenarios check that the empty date control is visible before comparing screenshots. The checklist scenario also checks the add and edit forms and the removal confirmation without changing the shared project.

The first six groups cover the 57 states reviewed on gameweld.eu for 1.0.162. CI uses a local demo project and never needs production credentials.

| Area | Images | States |
|---|---:|---|
| Public pages | 4 | Sign-in, changelog before and after switching language, method |
| Account and projects | 10 | Projects, new project, profile, notifications, quick open, empty and populated My tasks, personal card menu, overview, settings |
| Backlog | 6 | Lanes, add to scope, item menu, new item, filters, display options |
| Breakdown | 13 | Navigation, selected item, task menu, new task, archive confirmation, dependencies, links, attachments, new comment, remove attachment, edit and delete comment, task category |
| Workboard | 11 | Board, scope, board menu, archive confirmation, remove from scope, column and card menus, new card, history, requests, language switch |
| Task | 13 | Details, assignee, labels, calendar, blocking, move, delete confirmation, comment, editor, links, attachments, checklist draft, unsaved changes |
| Additional coverage | 3 | Trello import, administration and the people table |

The tests also check for clipped text, page overflow, unreachable columns and menus that move as content loads. The sign-in test verifies the real version before showing a fixed number for the screenshot. The rest of the site keeps the button's space but hides the number during capture. The public tests use a sample Google sign-in option, reset time and bilingual release notes. The populated My tasks view uses the demo Workboard cards in a browser-local response so the shared project stays unchanged.

## Browser test stability in GitHub Actions

Each pull request runs E2E and visual tests three times per engine in 21 isolated jobs. WebKit visual tests use one job per language in each repetition. The stability report combines the English and Polish results and checks each language across all three repetitions. Every sample starts a fresh API and database, so edits to the demo project cannot leak between runs. A failure leaves the other samples running and fails CI even when both other samples pass. Only the first sample contributes to the timing charts. On `main`, each suite runs once per engine before deployment.

If GitHub returns HTTP 404, lists no matching artifacts or returns only some of the 21 artifacts, the report job retries missing downloads after 2, 4, 8 and 16 seconds. It keeps the available samples for diagnosis even if retrieval fails. Authorization and extraction errors fail the download immediately.

Open **Browser test stability** in the Actions summary. Mixed expected and unexpected results indicate a flaky test. Consistent failures, skipped tests and incomplete results are reported separately. Timeouts count as failures. A missing report fails the stability check. Visual tests are compared within the same engine, viewport, language and theme. The summary shows up to 50 problems. Download `browser-stability-<run attempt>` for all results in JSON for 14 days. The failed job's Playwright report is available for seven days, with `-repeat-2` or `-repeat-3` appended for subsequent samples.

### Stability trends

Use the **Stability trends** link in the PR workflow summary to download a self-contained HTML report with six charts and expandable tables. The report covers the current PR run and up to 19 earlier completed PR runs of the same workflow, including failures. A rerun uses its own attempt number. The charts share a scale and start at the first available measurement. Tables retain the full window, newest first.

The rate is the percentage of tests that consistently met expectations among stable, flaky and consistently failing tests. Skipped tests are excluded. Incomplete samples, runner errors, expired reports and runs before data collection appear as gaps. Reports are available for 14 days. To extract the ZIP for the first attempt, run the following command with the workflow run ID.

```sh
gh run download RUN_ID --repo tosiabunio/GameWeld --name browser-stability-trends-1
```

### Investigating visual failures

1. If a comparison fails, open `playwright-report/visual/index.html`. In GitHub Actions, download the failing browser's artifact, such as `visual-regression-report-firefox`, within seven days. The report includes the expected image, the actual image and the highlighted differences. For a failed layout assertion, inspect the screenshot and trace.
2. Reproduce one failure with `make visual VISUAL_ARGS="--project=firefox-320x640-pl-dark -g profile"`. Local visual traces include a filmstrip. Visual CI for all three engines omits those continuous frames to reduce CPU usage but keeps DOM snapshots, sources, attachments and failure screenshots. Run all tests in one browser with `make visual VISUAL_ARGS="--project='webkit-*'"`, or use `make visual VISUAL_ARGS="views.spec.ts"` to check one file across all browsers.
3. If the change is intentional, use `make visual-update VISUAL_ARGS="--project=firefox-320x640-pl-dark -g profile"` to record just that case. Chromium keeps its original directories under `visual/baselines/`. Firefox and WebKit have their own `firefox/` and `webkit/` subdirectories there. Review the changed PNGs, run `make visual` again and include the reviewed files in the pull request. The comparison command mounts the baselines read-only and fails on missing images.

When upgrading Playwright, update the image tag and digest in both `visual/Dockerfile` and the `e2e` job in `.github/workflows/ci.yml`. CI passes that image to the post-deployment smoke tests. Run `node --test scripts/playwright-image.test.mjs` to check that all three suites use the same image and that its version matches `package-lock.json`. Use an unfiltered `make visual-update` only when you intend to review the whole set.

## Personas

Mock sign-in is enabled only in local and test configuration. The sign-in page offers four seeded personas: Dana Director, Devin Developer, Tess Tester, and Olivia Observer, who only reads. "Switch persona" in the header returns to the picker. All four are members of the seeded demo project, which contains the worked example from specification Section 17.

## If something goes wrong

- `make status` tells you whether the containers are up and the app answers.
- `make logs` shows the application output, including migration and seed messages.
- `make reset` is the reliable way back to a known state.

## Changing the port

The app listens on port 8090 by default. If that port is busy, run `APP_PORT=8091 make up` or export `APP_PORT` in your shell.
