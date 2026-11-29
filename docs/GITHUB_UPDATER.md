# GitHub Updater

## Purpose

This module updates the Apps Script project from a selected branch in
`brusvv/vt_sheets_filters`. It is intentionally separate from the
filtering and Rank Scroller runtime.

## Setup

1. In Apps Script, enable the **Apps Script API** for the associated Cloud project.
2. Add the OAuth scope `https://www.googleapis.com/auth/script.projects`.
3. Add the Drive scope `https://www.googleapis.com/auth/drive`.
4. Add `https://www.googleapis.com/auth/script.external_request`.
5. Enable the Advanced Google service / API access required for Apps Script Projects API.
6. Reload the spreadsheet and open **GitHub Updater → Configure GitHub Token**.
7. Save a fine-grained GitHub token limited to this repository with **Contents: Read-only**.

The updater uses the Apps Script Projects API through `UrlFetchApp`; it
does not require a write token for GitHub because GitHub is the read-only
source of truth.

## Update workflow

1. **Check Branches** lists remote branches and their current commit.
2. **Preview Update** pins the selected branch to one 40-character commit SHA.
3. The preview shows counts for additions, updates, unchanged files, and
   local-only managed files. No writes happen during preview.
4. **Install Previewed Update** rechecks branch HEAD to prevent stale-preview
   installation, asks for explicit YES/NO confirmation, creates a Drive
   snapshot, writes source files, then reads them back and verifies SHA-256.
5. The installed branch, commit, timestamp, project ID and backup ID are
   stored in Script Properties.

## Safety rules

- Only `config/`, `core/`, `filtering/`, `performance/`,
  `rankscroller/`, `scenarios/`, and `sorting/` are source-managed.
- Tests, docs, experiments, README, manifest, and local project files are
  not downloaded or overwritten.
- Files present locally but absent remotely are reported and **never deleted**.
- The updater never switches a live project to another branch automatically.
- Preview is pinned to an exact commit. If branch HEAD changes, a new preview
  is required.
- A complete Drive JSON backup is created before source changes.

## Important limitation in this MVP

The Apps Script Projects API `projects.updateContent` replaces the entire
project content collection as one request. This MVP preserves all local
files in the payload and changes only managed paths. It does not implement
transactional rollback if Google accepts a partial or ambiguous response.
After a failed or interrupted write, inspect the Drive backup and the live
project before retrying. A future hardening pass should add verified restore
from the JSON snapshot and per-file deployment journal.

## Tests

Run the repository's Node test suite:

```sh
node --test tests/*.test.cjs
```

The tests cover source-path allowlisting and remote-tree selection. They do
not simulate the Apps Script Projects API, Drive backup, or live workbook.
