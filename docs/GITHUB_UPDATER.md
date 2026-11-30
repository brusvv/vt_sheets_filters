# GitHub Updater and First Install Bootstrap

## Purpose

The repository has two entry paths that share the same source repository and
Apps Script Projects API, but serve different target-project states:

- **Bootstrap / First Install** creates the VT Rank Tracker source set in a
  brand-new spreadsheet-bound Apps Script project.
- **GitHub Updater** previews and updates an already installed project.

They are deliberately separate. The bootstrap is a standalone file and does
not depend on `githubUpdater.gs` being installed already.

## First install into a new project

### 1. Create the target project

1. Create a new Google Spreadsheet.
2. Open **Extensions → Apps Script** from that spreadsheet.
3. In the Apps Script editor, enable **Project Settings → Show
   "appsscript.json" manifest file in editor**.
4. Open `appsscript.json` and make sure the project has the required scopes.
   Preserve any existing fields such as `timeZone` and `runtimeVersion`.

Example manifest shape (merge the scopes into your existing manifest; do not
blindly replace project-specific settings):

```json
{
  "timeZone": "Etc/UTC",
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/script.projects",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets.currentonly"
  ]
}
```

5. In the Google Cloud project associated with Apps Script, enable the
   **Google Apps Script API**.

### 2. Add the bootstrap file

1. Create a new script file named `VT_RANK_BOOTSTRAP.gs`.
2. Copy the complete contents of
   [`bootstrap/VT_RANK_BOOTSTRAP.gs`](../bootstrap/VT_RANK_BOOTSTRAP.gs)
   into it.
3. Save the project.
4. Run `vtRankTrackerBootstrap()` from the Apps Script editor and authorize
   the requested Google permissions.

The bootstrap accepts only:
- its own bootstrap file;
- the untouched empty `myFunction()` starter file (if the editor created it);
- exactly one `appsscript.json`.

It refuses to run if it finds custom source files. This prevents first install
from overwriting an existing project. For an existing project, use the normal
updater instead.

### 3. Choose the branch and confirm

The bootstrap prompts for a GitHub branch. The default is
`github-updater`. It then:

1. resolves the branch to a full commit SHA;
2. reads the recursive Git tree at that exact commit;
3. selects only `.gs` files under the managed source directories;
4. checks required modules and detects duplicate basenames (Apps Script does
   not preserve Git directory paths in file names);
5. downloads the source in bounded batches and verifies each Git blob SHA-1
   and byte size;
6. shows the target spreadsheet, Script ID, branch, commit and file count;
7. rechecks branch HEAD and the target project after confirmation;
8. creates and reads back a Drive backup of the original project;
9. sends the complete source set plus the existing `appsscript.json` in one
   `projects.updateContent` request;
10. reads the project back and verifies every installed source by SHA-256.

The bootstrap file and untouched starter file are omitted from the target
payload. On success, the bootstrap removes itself; reload the spreadsheet to
see the **GitHub Updater** menu.

If the write was attempted but verification fails, bootstrap attempts to
restore the original project content and verifies that restoration. The Drive
backup remains available either way. A failed restore is reported explicitly.

### 4. GitHub authentication

The repository is public, so the bootstrap and updater can read it without a
GitHub token. A fine-grained token with **Contents: Read-only** access can be
configured in **GitHub Updater → GitHub Token → Configure Token** to increase API rate
limits. Never use a token with repository write permissions for this updater.

## Updating an existing project

1. Reload the spreadsheet and open **GitHub Updater**.
2. **Select Branch** displays available remote branches and their short HEAD SHAs on separate lines. Enter the exact branch name; the selection is persisted in Script Properties.
3. **Check for Updates** compares the installed commit with the selected branch and reports whether an update is available, including changed managed source files. It does not download source or modify Apps Script.
4. **What’s New** resolves the selected branch HEAD, reads its recursive Git tree, and compares each managed remote Git blob SHA with the corresponding local Apps Script file. It reports added, changed, unchanged and locally managed files that are absent from the branch. It pins the exact commit and saves this update plan in Script Properties; no source is changed.
5. **Install Update** opens an explicit YES/NO confirmation showing the selected branch and commit. On YES, the updater rechecks branch HEAD, creates a Drive backup, downloads the pinned sources, merges them with existing non-managed files, sends one whole-project update request and verifies the written files by SHA-256.
6. The updater uses `ScriptApp.getScriptId()` as the Apps Script project identifier for Projects API calls and preview identity checks.

### Backup retention

The updater stores snapshots in the `VT Rank Tracker Backups` Drive folder. The `backupRetentionCount` setting near the top of `core/githubUpdater.gs` controls automatic cleanup after a successful installation:

- `10` (default): keep the 10 newest updater backups.
- `0`: disable automatic cleanup and retain all backups.

Older matching backup files are moved to Google Drive trash only after the updated project has passed read-back verification and the installed manifest has been saved. The backup created for the current installation is always protected. Cleanup failures are reported as warnings and do not change the successful installation result. Only files whose names begin with `VT-Rank-Tracker-` are eligible; unrelated files in the folder are ignored.

The selected branch, installed commit, timestamp, Script ID and backup ID are stored in Script Properties. The branch selection persists across spreadsheet reloads.

## Managed source scope

Managed directories:
- `config/`
- `core/`
- `filtering/`
- `performance/`
- `rankscroller/`
- `scenarios/`
- `sorting/`

Only `.gs` files are installed. Tests, docs, experiments, workflow files,
README and `appsscript.json` are not imported by the updater.

GitHub directories are flattened to Apps Script file names. For example,
`rankscroller/rankScroller.gs` becomes Apps Script file `rankScroller.gs`.
The updater rejects duplicate basenames before Preview.

Files outside the managed source set are preserved. For removals, the updater
uses its previous install manifest to identify formerly managed files; it
does not treat arbitrary local scripts as repository-owned.

## Safety boundaries and current limitations

- Bootstrap is restricted to a new, spreadsheet-bound Apps Script project.
- Bootstrap preserves the target `appsscript.json`; it does not import
  repository manifest settings, change OAuth scopes, timezone or runtime.
- Bootstrap verifies source hashes and attempts to restore the original
  project if post-write verification fails.
- Normal updater creates a Drive snapshot before writing and verifies the
  resulting source, but **does not yet perform automatic rollback** if its
  update is ambiguous or verification fails. Inspect the backup and project
  before retrying in that situation.
- Neither path migrates the Google Sheets workbook, creates required sheets,
  fills formulas, or runs application setup functions. Source installation is
  not the same as workbook initialization.
- No live Apps Script project has been updated or runtime-acceptance-tested
  as part of this repository change.
- There is no deployment/version rollout step; these operations replace the
  bound project's source code.

## Tests

Run:

```sh
node --test tests/*.test.cjs
```

Tests cover source selection, flat Apps Script filename mapping, basename
collision guards, bootstrap empty-project preflight, branch-name validation
and Git blob SHA logic. They do not simulate Google OAuth, Drive, the Apps
Script Projects API or live workbook behavior.
