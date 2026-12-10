# Delta S Research

The public site is static HTML. Start the local CMS simulator from this checkout:

```sh
python3 -B local_server.py
```

Open [Admin](http://127.0.0.1:8765/admin/) or the [public site](http://127.0.0.1:8765/). Use this exact host address. The simulator binds only to loopback and requires no credentials or dependencies beyond Python 3.11+. It serves repository files beneath a process-local overlay. Simulated publications and their version history last until the process stops. The public site served by the simulator reflects this overlay immediately. IndexedDB drafts live in the current browser profile and are scoped to the port, and staged images become durable browser drafts after saving the article. The simulator does not write article files to the working tree.

## Content workflow

- Start from All Content or a category to edit a published article. The original file is the baseline for visual edits. Protected components keep their original HTML. Use Source view to inspect the complete HTML.
- Enter chart and table data directly in cells. Bulk import accepts pipe- or tab-separated text. Charts render in both the editor and chart dialog. Historical tables with merged cells, a footer, grouped columns, or irregular row widths retain direct text editing instead of grid resizing.
- Use Media Library to stage raster images, inspect their document references, or confirm local removal of unreferenced images. The simulator checks current pages, original checkout pages, and retained simulation versions. The browser adds its own saved drafts. Other browser profiles are outside that draft check. Filename matching is conservative and may flag a coincidental filename mention. Simulated removal lasts for the current server process.
- Edit standalone images or image figures from the image toolbar. Replacing an image preserves its existing HTML attributes. Review responsive sources if an image has a srcset pointing to older variants. Preview uses draft images, and a simulated publication writes the referenced assets alongside the article.
- Use Advanced source on a protected component to inspect the original and check a local HTML/SVG edit. The dialog shows a diff before allowing an edit. Existing executable sections are read-only. Legacy code remains in the saved source when left unchanged.
- Preview runs in an opaque sandbox. Known financial charts use the site's chart renderer. Legacy scripts and external embeds are disabled in previews and retained in the article file.
- Save draft stores the local editing state. If another local revision has appeared, use Rebase draft for unrelated changes. When the same article has changed, keep the original draft and compare it with the current article before carrying over edits.
- Unpublish retains a withdrawal page at the article URL. Delete makes the URL return 404 in the simulation. Both prompt twice and retain the previous article in Version History. Image files remain available.
- Version History includes simulation revisions and up to 30 local Git revisions per document from the original baseline. Restoring creates a new simulated revision. The initial Announcements list is empty.

## Verification

```sh
node tests/baseline.mjs
node tests/editor.mjs
node tests/simulation.mjs
python3 -B local_server.py 8767 --test
```

The baseline check compares all 50 managed documents against commit `b5f044c` after removing the intentional navigation and shared asset references. It also checks byte-for-byte no-change serialization and verifies protected SVG and script ranges survive title edits. The simulation check runs its own server on port 8768 and exercises indexing, pinned order, asset delivery, stale revisions, unpublish, delete, restore, baseline history, and request boundaries.

Open [the editor browser suite](http://127.0.0.1:8767/tests/editor-browser.html) for cell editing, chart rendering, standalone images, consecutive rich-text edits, source validation and sandbox checks. Open [the browser matrix](http://127.0.0.1:8767/tests/browser.html) while the test server is running. It checks 56 surfaces at 320, 375, 390, 430, 768, 1024, and 1440 CSS pixels. The 1440 px check compares selected article, heading, listing and footer geometry and typography with the original 54 pages. The test server blocks external resources, so both sides use local font fallbacks. The matrix is a layout check; browser-specific behavior and animation timing are separate from this comparison.

## Change map

- `admin/` contains the workspace, visual editor, shared serialization, preview isolation, index generation, local storage adapter, and article templates derived from the reference editor.
- `announcements/` contains the public announcement index and its initial empty state.
- `content/` contains the baseline article and image catalogs.
- `assets/` contains shared responsive CSS, the collapsible navigation, and the local financial chart renderer.
- `local_server.py` contains the simulator. `tests/` contains repeatable checks. `.gitignore` excludes the original editor and macOS metadata.
- Existing public HTML adds the shared navigation assets and announcement link. The listing pages have bounded regions for simulated index regeneration.

### Local results

- 50 managed documents passed byte-for-byte no-change serialization. Removing the three intentional shared-navigation additions restored each document to its Git baseline bytes.
- The browser matrix passed 392 width checks with no root overflow. The 54 desktop geometry and typography comparisons matched their baseline samples.
- Browser checks exercised historical text editing, draft reopening, image resolution, a zero-value chart, simulated publication, pinned announcement creation, the narrow menu and Escape behavior, and the Options Guide source and phone preview.
- The simulator integration test passed the origin and path checks, pinned ordering, image delivery, stale revision rejection, withdrawal/404 behavior, and restoration.
- Original page URLs and current table of contents anchors remain intact. The visual editor treats arbitrary SVG and legacy script blocks as protected. The static public publication continues carrying existing scripts, while the sandbox preview intentionally omits them.

## Phase 2 local acceptance

Start the local server from the checkout:

```sh
cd ~/Documents/Codex/delta-s-research
python3 -B local_server.py
```

Open the main pages from a second Terminal on macOS:

```sh
open 'http://127.0.0.1:8765/'
open 'http://127.0.0.1:8765/admin/'
open 'http://127.0.0.1:8765/research.html'
open 'http://127.0.0.1:8765/market-insights.html'
open 'http://127.0.0.1:8765/education.html'
open 'http://127.0.0.1:8765/options-guide.html'
open 'http://127.0.0.1:8765/announcements/'
```

Run the automated suites in order:

```sh
node tests/baseline.mjs
node tests/editor.mjs
node tests/simulation.mjs
node tests/phase2.mjs
python3 -B local_server.py 8767 --test
```

The editor browser suite runs at `/tests/editor-browser.html` and the responsive matrix at `/tests/browser.html` on port 8767. The Phase 2 suite exercises malformed HTTP and TLS input, normal HTTP recovery and logging, response headers, favicon sizes, and icon references on current pages and templates. The baseline suite excludes the intentional brand-icon Head block and prior shared navigation additions from its Git comparison.

The Admin uses local Inter, monochrome design tokens, mobile sidebar controls, and in-page confirmations. The narrow public menu retains its 950 px breakpoint. The supplied logo is cropped proportionally, centered on black and resampled for the icon files. The original reference and acceptance screenshots are kept under the ignored `.acceptance/` directory and are excluded from the local server's file routing. The desktop browser checks cover rendered pages at the requested widths. Native Chrome and Safari tab chrome and the iOS home-screen installation flow require browser or device verification.

## Phase 2.1 content organization

- `content/catalog.json` stores the individual document entries. An Insight's optional `groupId` is its manual assignment. Empty or missing means Ungrouped.
- `content/organization.json` stores an ordered list of up to three highlighted Research paths, month groups with stable IDs and unique `YYYY-MM` months, and the permanent announcement number ledger. A deleted announcement's path retains its reservation, so restoring it recovers its number and a different path gets the next number.
- New publication timestamps use ISO 8601. Public times use HKT (UTC+8). Set either a historical date only or a historical local date and time when needed. Title, body and pin changes keep the previously recorded first publication time. Edits record a separate update time.
- The 22 initial Weekly Insights were grouped using the Sunday of the ISO week containing the existing week start. This is an archival rule and adds no historical publication dates. Initial distribution: April 4, May 5, June 4, July 4, August 5 (2026). Changes to a group's display name do not change its stable ID. The public archive opens the latest nonempty group and keeps Ungrouped entries searchable. The Admin supports one-at-a-time and bulk assignments, plus deletion of empty groups.
- Research and Insights publish their search metadata with their indexes in the same simulated revision. Search includes only published entries from the corresponding category. Highlights start empty. Test publications, configurations and number reservations live only in the simulator's memory until it stops.

Run the earlier suites plus `node tests/organization.mjs`. Use `python3 -B local_server.py 8772 --test` for the existing browser matrix, editor harness and `/tests/organization-browser.html`. Use the default port for actual local review. In a second macOS Terminal:

```sh
open 'http://127.0.0.1:8765/' 'http://127.0.0.1:8765/admin/' \
  'http://127.0.0.1:8765/research.html' 'http://127.0.0.1:8765/market-insights.html' \
  'http://127.0.0.1:8765/announcements/'
```

Phase 2.1 browser captures are in the ignored `.acceptance/phase-2.1/` directory. Screenshots bearing “Local QA” use isolated, synthetic fixtures. The responsive matrix omits desktop comparison of the intentionally reorganized Weekly Insights index but still measures its width at all seven breakpoints.

## Phase 2.2 editor and layout checks

Bullet and numbered lists use native `ul`, `ol` and `li` markup. Use **+ Add list item** or press Enter at the end of an item to add another item. Shift+Enter adds a line break. Use the item controls or Tab/Shift+Tab to change nesting; **Indent as** can switch the child list type. Escape leaves the editor field and focuses **Add list item**, where Tab resumes normal navigation. Paste multiline text or HTML lists to insert multiple items. Undo and Redo operate within the current editing session.

The homepage shows at most the two newest published announcements after Contact and before the footer. Pinning and edit timestamps do not affect the homepage order. Publication times are compared in chronological order, grouped by HKT calendar day. On the same day, announcements with a recorded time precede date-only records. Permanent announcement number, then path, breaks remaining ties. The homepage displays `YYYY.MM.DD`. The independent archive keeps its pinned-first ordering, full dates and HKT timestamps. An empty homepage section remains hidden.

Run `node tests/phase22.mjs` with the existing Node suites. On a local `--test` server, `/tests/phase22-browser.html` checks editor interactions. The optional `?layout=1` checks the Research layouts on a simulation where the three historical articles have been highlighted. Browser screenshots are in the ignored `.acceptance/phase-2.2/` directory. The test fixtures use an isolated port and have not been committed to the content catalog.

## Phase 2.3 visual media picker

In the Article Editor's image dialog, choose **Browse Media Library** to search shared local media and staged images visually. Select a tile to see its dimensions and preview, then **Select Image** and **Apply** in the image dialog. **Upload New Image** stages a raster image and selects it without publishing. Filename sorting is always available. Recently added sorting uses the current tab's staging times and dates from recorded simulated publications. Assets without a known addition time sort after dated assets.

Run `node tests/media-picker.mjs` and open `/tests/media-picker-browser.html` on a local `--test` server. Screenshots are in the ignored `.acceptance/phase-2.3/` directory. Test uploads use an isolated port and are not part of the content catalog.

## Production integration checkpoint

The local CMS and mock tests run with `python3 -B local_server.py`. The static production Admin routes its authenticated requests directly to the GitHub REST API. It does not use Python or silently fall back to the simulator. A PAT stays in the active page's adapter closure and is cleared on sign-out or page exit. Browser drafts remain local. The pending-update receipt contains only commit hashes and a file count. No deployment is inferred from a successful Git commit.

**Production configuration.** The publishing target is `jsinn003/delta-s-research:main`. The Owner confirmed a public repository, branch-based Pages from `main` at `/`, custom domain `deltasresearch.com`, enforced HTTPS, no classic branch protection or repository rulesets, and two successful `pages-build-deployment` runs. A read-only check also confirmed the remote `main` CNAME is `deltasresearch.com`.

**Release gate.** The configuration keeps `enabled: false` until the Owner explicitly approves activation. Complete these checks before accepting real credentials:

1. Accept the shared-origin trust model for everyone and everything able to write or deploy to the origin. A repository writer or compromised writer credential can bypass CMS safeguards and change Admin code, publish executable same-origin content, or register a Service Worker. HTTPS, CSP, and memory-only storage cannot isolate Admin from compromised code on its own origin. Restrict write access and review direct changes, deployment inputs, and executable assets. If the deployment or a writer credential is compromised, stop signing in, revoke affected PATs, and restore a known-good revision before resuming.
2. Confirm the credential and hosting policy. Review the [GitHub Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#b-account-terms) and [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). Pages restricts commercial hosting uses and advises against sensitive transactions. The Admin loads from Pages and sends the PAT directly to GitHub's API over HTTPS, but the Owner should confirm the intended usage before activation.
3. Upload and review the locked release first. Check the HTTPS origin, deployed commit, JavaScript module MIME type, and exclusions such as `/tests/`, `/_reference/`, and `/.acceptance/`. Open Admin directly in a clean browser session. Wrong origin, framing, an opener, a controlling Service Worker, or any Service Worker registration on the origin blocks sign-in. Keep these checks in place.
4. After sign-off, review a separate commit that sets `enabled: true`. Only then test the authorized PAT scope and verify that a controlled CMS commit triggers `pages-build-deployment`. Check the deployed hash and public content independently.

External visitors have no repository write access by virtue of visiting Admin or viewing the public repository. The API enforces credentials, and the CMS validates publishing paths and active content, isolates the preview, and sends credentials only to GitHub's API. External phishing, compromised browser extensions, and previously compromised site or deployment code remain risks because credentials are used in the browser.

The publish plan writes blobs and a tree, creates one commit with the observed head as parent, and updates its branch reference without force. The two checks of the branch head and the non-forced update protect against ordinary competing commits. The GitHub Ref API does not provide a compare-and-swap parameter, so operators must avoid force-pushes and administrative resets during CMS activity. The public editing source contains published article HTML and public metadata only. Active content is checked before upload. Inline scripts are accepted only where their bytes and original document path match the reviewed manifest. New executable embeds are blocked. Older Git revisions with unreviewed scripts need review before restoration. Production media removal is blocked unless complete historical-reference verification is available. The adapter currently reports current-page references and deliberately blocks repository media deletion; staged files can still be removed when unreferenced. This deletion restriction does not affect uploads or publication.

### Owner and Partner setup after release approval

In GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens**. Each authorized person should create their own credential under their own GitHub account if GitHub offers the required repository scope. Select **Only select repositories** and select just `jsinn003/delta-s-research`. Give **Contents: Read and write** and the implicit **Metadata: Read-only** permission. Choose **No expiration** only if GitHub offers it and the Owner accepts the lifetime risk under the applicable policy. Treat each token as an Owner credential within that repository. Each token can be revoked independently and acts as its issuing account. The CMS grants no separate article-level roles.

GitHub's terms restrict sharing a personal login. Do not distribute an Owner-issued PAT as a substitute for Partner's own authorized credential. GitHub's [fine-grained PAT limitations](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations) exclude repository collaborators and outside collaborators from contributing with this token type. If Partner's access is via a collaborator invitation to this personal repository, leave Partner onboarding blocked until GitHub confirms a supported path with the required scope. Owner-only activation can be reviewed separately. Store each credential in its operator's own password manager. Use the password manager's autofill on the actual, approved `https://deltasresearch.com/admin/` page. A GitHub username/password login is not part of this CMS. Log out when finished. Revoke an individual token from the token list in the Owner account and create a replacement if needed. Repository rules, account permissions and token scope are enforced by GitHub. The CMS's client-side path restrictions do not limit what the holder can submit directly to GitHub.

### Owner deployment runbook

1. Confirm the recorded Pages and Actions settings have not changed before issuing the commands. Under the confirmed branch-based source, uploading `website-upgrade` does not change the Pages source. Pushing or merging into `main` can deploy production.
2. Upload the locked release for review. The commands below are for the Owner after approval.

```sh
cd ~/Documents/Codex/delta-s-research
git switch website-upgrade
git status --short --branch
git push -u origin website-upgrade
```

3. Review the changes in a GitHub PR into `main`, or use the following commands if the Owner intentionally chooses direct integration. Stop if fast-forward or merge fails and review the divergence before continuing.

```sh
git fetch origin
git switch main
git merge --ff-only origin/main &&
git merge --no-ff origin/website-upgrade &&
git push origin main
```

4. In **Actions** and **Deployments**, confirm the exact commit was deployed. Check the live public pages, image and favicon URLs, and the Admin login. After the separate activation rollout, the first true publication should be an explicit Owner-approved test with public-safe content. Compare the resulting hash to the deployed revision and verify the article and image URLs. Test the separately issued Partner credential only after Owner verification.
5. For rollback, keep the pre-launch hash and favor an ordinary revert commit that preserves history. Inspect and review the revert locally before pushing it. For a true merge commit use `git revert -m 1 MERGE_SHA`. For a single CMS commit use `git revert CMS_SHA`. Never rewrite production history for this rollback.

### Daily operations

Start in Research, Weekly Insights or Announcements. Open an existing article or create one, add images through the Media Gallery, save the local draft, and check both preview layouts before publishing. Set an Insight's month group or manage groups from Weekly Insights. Manage and reorder up to three Research highlights from Research. Announcements retain permanent numbers and existing first publication times. Use Unpublish to keep the URL with a notice, Delete to remove it, and Version History to recreate a prior revision. Older published material can remain accessible in public Git history.

When GitHub reports a conflict, keep the local draft, reload the remote project in Settings, compare the current article and use the existing draft rebase flow if its base content is still unchanged. Reconcile overlapping edits before retrying. When a reference-update response is lost, use **Settings → Verify pending commit** before attempting another publish. On token rejection, save the draft locally, sign out and sign in with a valid replacement. A successful commit means **Deployment pending** until the Owner verifies Pages independently.

### Production verification scope

```sh
node tests/github.mjs
python3 -B local_server.py 8787 --test
```

Open `http://127.0.0.1:8787/tests/production-browser.html` for the Mock authentication/publishing UI and public markup checks. No live credential, write permission, branch update or deployment has been tested. The Pages settings are recorded from Owner verification, and the remote CNAME was verified independently. Actual PAT write access, the API-to-Pages trigger, and publication on the custom domain remain live acceptance checks. Consult [GitHub Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [Pages limits and use restrictions](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), [fine-grained tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), and [Git reference updates](https://docs.github.com/en/rest/git/refs).
