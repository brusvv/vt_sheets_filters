# GitHub Updater

## Purpose

A guarded updater for the VT Rank Tracker Apps Script project, sourced from
`brusvv/vt_sheets_filters`. The updater is a separate subsystem and does not
change the filtering or Rank Scroller algorithms.

## Setup

1. Enable the **Apps Script API** in the Google Cloud project associated with
   the Apps Script project.
2. Ensure the Apps Script project has OAuth scopes:
   - `https://www.googleapis.com/auth/script.projects`
   - `https://www.googleapis.com/auth/drive`
   - `https://www.googleapis.com/auth/script.external_request`
3. Reload the spreadsheet. Use **GitHub Updater → Configure GitHub Token**.
4. Save a fine-grained GitHub token limited to this repository with
   **Contents: Read-only** permission.

The Apps Script Projects API `projects.getContent` / `projects.updateContent`
is used through `UrlFetchApp`. GitHub is a read-only source.

## Workflow

1. **Check Branches** lists current branch names and commit SHAs.
2. **Preview Update** accepts a branch name and pins its current 40-character
   commit SHA. It shows source file additions/updates/unchanged counts and
   local-only managed files. Preview does not write to the project.
3. **Install Previewed Update** rechecks the selected branch SHA, requires an
   explicit YES confirmation, exports a Drive backup, downloads all changed
   source from the pinned commit, and performs one Apps Script project content
   update.
4. The updater reads the project back and verifies SHA-256 for every file it
   wrote. Successful install metadata and backup ID are retained in Script
   Properties.

## Managed source scope

Managed directories:
- `config/`
- `core/`
- `filtering/`
- `performance/`
- `rankscroller/`
- `scenarios/`
- `sorting/`

Only `.gs` files are included in the first version. Tests, docs, experiments,
workflow files, README and manifest are not installed.

The updater preserves every file outside the managed set, including local
custom Apps Script files. Managed files that exist locally but are absent
remotely are reported; they are not deleted automatically. Directory prefixes
are not used to infer ownership of files outside the allowlist.

## Safety and recovery

- Preview pins an exact commit. A changed branch HEAD invalidates the preview.
- The live Apps Script project is checked before writing.
- The complete project is read, merged in memory, and sent in one
  `projects.updateContent` request to avoid replacing the project repeatedly
  for every source file.
- A Drive JSON snapshot is created before the write.
- The post-write read-back checks every changed file.
- A script lock prevents two updater installations from running concurrently.

The Apps Script Projects API update is a whole-project content replacement,
not a transaction with guaranteed rollback. If the update response is
ambiguous or read-back fails, stop and inspect the Drive backup and live
project before retrying. This version does not automatically restore a
backup; automatic rollback remains a hardening item.

## Limitations

- No live Apps Script project has been updated or acceptance-tested as part
  of this repository change.
- This updater does not install `appsscript.json`, change project settings,
  edit triggers, or delete files.
- GitHub branches are selectable, but this first version does not merge
  branches or resolve conflicts.
- The installed files are source files in the current Apps Script project;
  there is no deployment/version rollout step.

## Tests

```sh
node --test tests/*.test.cjs
```

Node tests verify source allowlisting, file type mapping, and Git blob SHA.
They do not simulate OAuth, Drive export, Apps Script Projects API writes,
or real workbook behavior.
