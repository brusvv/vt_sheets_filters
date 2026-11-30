/**
 * GITHUB UPDATER
 *
 * Safe, explicit updater for the VT Rank Tracker Apps Script project.
 *
 * Flow:
 * 1. Select a remote branch.
 * 2. Show what's new for the selected branch.
 * 3. Confirm installation explicitly.
 * 4. Back up the current Apps Script project.
 * 5. Apply only managed source files and verify read-back.
 *
 * Requires the Advanced Google service "Drive API" only for export/backup.
 * GitHub access uses UrlFetchApp and a token stored in Script Properties.
 */

const GITHUB_UPDATER = Object.freeze({
  owner: 'brusvv',
  repository: 'vt_sheets_filters',
  defaultBranch: 'github-updater',
  apiBase: 'https://api.github.com',
  rawBase: 'https://raw.githubusercontent.com',
  tokenProperty: 'GITHUB_UPDATER_TOKEN',
  installedProperty: 'GITHUB_UPDATER_INSTALLED_MANIFEST',
  previewProperty: 'GITHUB_UPDATER_PREVIEW',
  selectedBranchProperty: 'GITHUB_UPDATER_SELECTED_BRANCH',
  backupFolderProperty: 'GITHUB_UPDATER_BACKUP_FOLDER_ID',
  backupFolderName: 'VT Rank Tracker Backups',
  backupFilePrefix: 'VT-Rank-Tracker-',
  // Number of newest backups to retain after a successful installation.
  // Set to 0 to disable automatic cleanup and keep every backup.
  backupRetentionCount: 10,
  managedPrefixes: [
    'config/',
    'core/',
    'filtering/',
    'performance/',
    'rankscroller/',
    'scenarios/',
    'sorting/'
  ],
  managedExtensions: ['gs'],
  excludedPrefixes: [
    'tests/',
    'docs/',
    'experiments/',
    '.github/'
  ],
  excludedFiles: [
    'README.md',
    'package.json',
    'appsscript.json'
  ],
  maxFileBytes: 250000
});


/** Adds updater commands without replacing the existing menus. */
function onOpenGitHubUpdater_() {
  const ui = SpreadsheetApp.getUi();
  const tokenConfigured = Boolean(githubUpdaterGetToken_());

  const tokenMenu = ui.createMenu('GitHub Token')
    .addItem(tokenConfigured ? 'Update Token' : 'Configure Token', 'configureGitHubUpdaterToken')
    .addItem('Check Token Status', 'showGitHubUpdaterTokenStatus')
    .addItem('Remove Saved Token', 'removeGitHubUpdaterToken');

  ui.createMenu('GitHub Updater')
    .addSubMenu(tokenMenu)
    .addSeparator()
    .addItem('First Install / Bootstrap Guide', 'showGitHubBootstrapGuide')
    .addItem('Select Branch', 'selectGitHubUpdaterBranch')
    .addItem('Check for Updates', 'checkGitHubUpdaterUpdates')
    .addItem('What’s New', 'previewGitHubUpdate')
    .addItem('Install Update', 'installPreviewedGitHubUpdate')
    .addItem('Show Last Update', 'showGitHubUpdaterStatus')
    .addToUi();
}


/**
 * Stores a fine-grained GitHub token in Script Properties.
 * Required permission: Contents: read-only for the configured repository.
 */
function configureGitHubUpdaterToken() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    'GitHub Updater',
    'Enter a GitHub token with read-only Contents access to brusvv/vt_sheets_filters.',
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;

  const token = String(response.getResponseText() || '').trim();
  if (!token || token.length < 20) {
    ui.alert('Token was not saved: value is empty or too short.');
    return;
  }

  PropertiesService.getScriptProperties()
    .setProperty(GITHUB_UPDATER.tokenProperty, token);
  ui.alert('GitHub token saved in Script Properties.');
}


/**
 * Shows whether a token exists without exposing the secret itself.
 * Tokens are kept in Script Properties and are not written to source files.
 */
function showGitHubUpdaterTokenStatus() {
  const configured = Boolean(githubUpdaterGetToken_());
  SpreadsheetApp.getUi().alert(
    'GitHub Token',
    configured
      ? 'Token status: configured. The token is stored in this Apps Script project (Script Properties).'
      : 'Token status: not configured. Add a fine-grained PAT with Contents: Read-only access to brusvv/vt_sheets_filters.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}


/** Removes the saved token after explicit confirmation. */
function removeGitHubUpdaterToken() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    'Remove GitHub Token',
    'Remove the saved token from this Apps Script project? Future GitHub requests will use unauthenticated public API access and may hit the lower rate limit.',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return;
  PropertiesService.getScriptProperties().deleteProperty(GITHUB_UPDATER.tokenProperty);
  ui.alert('Saved GitHub token removed from Script Properties.');
}


/**
 * Lists branches for display and persists the user's exact branch selection.
 * Apps Script menus do not support a native select control, so the user enters
 * one exact branch name after reviewing the available list.
 */
function selectGitHubUpdaterBranch() {
  const branches = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/branches?per_page=100'
  );
  if (!Array.isArray(branches) || !branches.length) {
    throw new Error('GitHub returned an empty branch list.');
  }

  const selected = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.selectedBranchProperty) || GITHUB_UPDATER.defaultBranch;
  const lines = branches.map(function (item) {
    return (item.name === selected ? '▶ ' : '  ') +
      item.name + '  ' + item.commit.sha.slice(0, 12);
  });
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    'Select GitHub Branch',
    'Available branches (▶ = currently selected):\n\n' +
      lines.join('\n') +
      '\n\nEnter the exact branch name to use:',
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;

  const branchName = String(response.getResponseText() || '').trim();
  if (!branchName) {
    ui.alert('Branch was not changed.');
    return;
  }
  const branch = branches.filter(function (item) {
    return item.name === branchName;
  })[0];
  if (!branch) {
    ui.alert('Unknown branch: ' + branchName + '\\nSelect a name from the list.');
    return;
  }

  PropertiesService.getScriptProperties().setProperty(
    GITHUB_UPDATER.selectedBranchProperty, branch.name
  );
  ui.alert(
    'GitHub branch selected',
    'Branch: ' + branch.name + '\\nHEAD: ' + branch.commit.sha,
    ui.ButtonSet.OK
  );
}


/** Returns the branch selected for all subsequent updater operations. */
function githubUpdaterGetSelectedBranch_() {
  return PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.selectedBranchProperty) ||
    GITHUB_UPDATER.defaultBranch;
}


/**
 * Compares the installed commit with the selected branch HEAD.
 * Only GitHub's commit comparison metadata and changed-file list are read;
 * no source files are downloaded and no Apps Script files are modified.
 */
function checkGitHubUpdaterUpdates() {
  const ui = SpreadsheetApp.getUi();
  const manifestRaw = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.installedProperty);
  if (!manifestRaw) {
    ui.alert(
      'Update check unavailable',
      'No installed commit is recorded. Run “What’s New” first to prepare the update plan.',
      ui.ButtonSet.OK
    );
    return;
  }

  const manifest = JSON.parse(manifestRaw);
  if (!manifest.commit || !/^[a-f0-9]{40}$/i.test(manifest.commit)) {
    throw new Error('Installed manifest does not contain a valid base commit SHA.');
  }

  const branchName = githubUpdaterGetSelectedBranch_();
  const branch = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/branches/' + encodeURIComponent(branchName)
  );
  const head = branch && branch.commit && branch.commit.sha;
  if (!/^[a-f0-9]{40}$/i.test(String(head || ''))) {
    throw new Error('GitHub did not return a valid HEAD SHA for ' + branchName + '.');
  }

  if (head === manifest.commit) {
    ui.alert(
      'VT Rank Tracker · Updates',
      'Already up to date.\n\nBranch: ' + branchName +
      '\nInstalled commit: ' + head,
      ui.ButtonSet.OK
    );
    return;
  }

  const comparison = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/compare/' +
    manifest.commit + '...' + head
  );
  if (!comparison || !comparison.status) {
    throw new Error('GitHub compare endpoint returned an incomplete response.');
  }
  if (comparison.total_commits > 0 && !Array.isArray(comparison.files)) {
    throw new Error('GitHub did not return the changed-file list; refusing an incomplete update check.');
  }
  if (Array.isArray(comparison.files) && comparison.files.length >= 300) {
    throw new Error('GitHub comparison reached its 300-file response limit. Use a narrower update range or inspect the branch manually.');
  }

  const managedChanges = githubUpdaterGetManagedChanges_(comparison.files || []);
  const status = comparison.status;
  let lines = [
    'Branch: ' + branchName,
    'Installed: ' + manifest.commit,
    'Remote HEAD: ' + head,
    'Commit relation: ' + status,
    'Commits ahead: ' + Number(comparison.ahead_by || 0),
    'Commits behind: ' + Number(comparison.behind_by || 0),
    'Changed files in comparison: ' + (comparison.files || []).length,
    'Changed managed source files: ' + managedChanges.length,
    ''
  ];

  if (status === 'behind') {
    lines.push('The selected branch is behind the installed commit. No update can be applied from this branch.');
  } else if (status === 'diverged') {
    lines.push('The selected branch and installed commit have diverged. Review the branch/base before updating.');
  } else if (!managedChanges.length) {
    lines.push('There are new commits, but no managed .gs source files changed. No source update is required.');
  } else {
    lines.push('Managed source changes:');
    managedChanges.slice(0, 60).forEach(function (file) {
      lines.push(
        '• ' + file.status.toUpperCase() + '  ' + file.filename +
        '  +' + Number(file.additions || 0) +
        ' / -' + Number(file.deletions || 0)
      );
    });
    if (managedChanges.length > 60) {
      lines.push('… and ' + (managedChanges.length - 60) + ' more files');
    }
    lines.push('', 'Open “What’s New” to inspect the complete update plan.');
  }

  ui.alert('VT Rank Tracker · updates', lines.join('\n'), ui.ButtonSet.OK);
}


/**
 * Previews a pinned branch commit. No Spreadsheet files are modified.
 * The selected branch is read from a prompt and the commit SHA is pinned.
 */
function previewGitHubUpdate() {
  const ui = SpreadsheetApp.getUi();
  const branch = githubUpdaterGetSelectedBranch_();
  const branchData = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/branches/' +
    encodeURIComponent(branch)
  );
  const commitSha = branchData.commit && branchData.commit.sha;
  if (!commitSha || !/^[a-f0-9]{40}$/i.test(commitSha)) {
    throw new Error('Could not resolve branch HEAD to a full commit SHA.');
  }

  const tree = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/git/trees/' + commitSha + '?recursive=1'
  );
  if (tree.truncated) {
    throw new Error('Git tree is truncated; refusing an incomplete update preview.');
  }

  const remoteFiles = githubUpdaterManagedTree_(tree.tree || []);
  githubUpdaterAssertUniqueAppsScriptNames_(remoteFiles);
  const project = ScriptApp.getScriptId();
  const localFiles = githubUpdaterGetLocalFiles_();
  const localByName = {};
  localFiles.forEach(function (file) {
    localByName[file.name] = file;
  });

  const changes = remoteFiles.map(function (remote) {
    const localName = githubUpdaterParsePath_(remote.path).name + '.gs';
    const local = localByName[localName];
    return {
      path: remote.path,
      sha: remote.sha,
      size: remote.size || 0,
      action: local ? (local.sha === remote.sha ? 'UNCHANGED' : 'UPDATE') : 'ADD'
    };
  });

  // Apps Script file names are flat (no repository directories). Track
  // removals only from our previous install manifest; arbitrary local files
  // must remain user-owned and must not block updates.
  const previousManifestRaw = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.installedProperty);
  const previousManifest = previousManifestRaw ? JSON.parse(previousManifestRaw) : null;
  const remoteNames = {};
  remoteFiles.forEach(function (file) {
    remoteNames[githubUpdaterParsePath_(file.path).name + '.gs'] = true;
  });
  const localOnly = previousManifest && Array.isArray(previousManifest.files)
    ? previousManifest.files.filter(function (file) {
        const name = githubUpdaterParsePath_(file.name).name + '.gs';
        return !remoteNames[name];
      }).map(function (file) { return file.name; })
    : [];

  const preview = {
    version: 1,
    repository: GITHUB_UPDATER.owner + '/' + GITHUB_UPDATER.repository,
    branch: branch,
    commit: commitSha,
    projectId: project,
    createdAt: new Date().toISOString(),
    changes: changes,
    localOnly: localOnly
  };

  PropertiesService.getScriptProperties().setProperty(
    GITHUB_UPDATER.previewProperty,
    JSON.stringify(preview)
  );

  const counts = changes.reduce(function (acc, item) {
    acc[item.action] = (acc[item.action] || 0) + 1;
    return acc;
  }, {});
  const message = [
    'Branch: ' + branch,
    'Pinned commit: ' + commitSha,
    'Project: ' + project,
    'Files: ' + changes.length,
    'Add: ' + (counts.ADD || 0),
    'Update: ' + (counts.UPDATE || 0),
    'Unchanged: ' + (counts.UNCHANGED || 0),
    'Local-only managed files (not deleted): ' + localOnly.length,
    '',
    'Update information is ready. No files changed.'
  ].join('\n');

  ui.alert('VT Rank Tracker · What’s New', message, ui.ButtonSet.OK);
}


/**
 * Installs the previously previewed exact commit after explicit confirmation.
 * The current project is exported to Drive before any update is attempted.
 */
function installPreviewedGitHubUpdate() {
  const ui = SpreadsheetApp.getUi();
  const raw = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.previewProperty);
  if (!raw) {
    ui.alert('Run “What’s New” first to review the available changes.');
    return;
  }

  const preview = JSON.parse(raw);
  if (preview.localOnly && preview.localOnly.length) {
    throw new Error('Install blocked: current managed files are absent from the source branch.');
  }
  if (preview.projectId !== ScriptApp.getScriptId()) {
    throw new Error('Preview belongs to a different Apps Script project.');
  }
  if (preview.repository !== GITHUB_UPDATER.owner + '/' + GITHUB_UPDATER.repository) {
    throw new Error('Preview repository mismatch.');
  }

  const currentBranch = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/branches/' +
    encodeURIComponent(preview.branch)
  );
  if (!currentBranch.commit || currentBranch.commit.sha !== preview.commit) {
    throw new Error('Branch HEAD changed after preview. Create a new preview.');
  }

  const answer = ui.alert(
    'Install Update?',
    'Install changes from branch ' + preview.branch + '?\n' +
    'Commit: ' + preview.commit + '\n\n' +
    preview.changes.filter(function (x) { return x.action !== 'UNCHANGED'; }).length +
    ' managed source files will be updated. Local-only files will be preserved.\n\n' +
    'A Drive backup will be created before installation.',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Another script operation is running. Try again later.');
  }

  try {
    const latest = githubUpdaterFetchJson_(
      '/repos/' + GITHUB_UPDATER.owner + '/' +
      GITHUB_UPDATER.repository + '/branches/' +
      encodeURIComponent(preview.branch)
    );
    if (!latest.commit || latest.commit.sha !== preview.commit) {
      throw new Error('Branch HEAD changed before install. Nothing was written.');
    }

    const backup = githubUpdaterCreateBackup_();
    const files = preview.changes;
    const installed = [];
    for (let i = 0; i < files.length; i++) {
      const item = files[i];
      const content = item.action === 'UNCHANGED'
        ? githubUpdaterGetExistingSource_(item.path)
        : githubUpdaterFetchRaw_(preview.commit, item.path);
      installed.push({
        name: item.path,
        source: content,
        sha256: githubUpdaterSha256_(content)
      });
    }

    // Projects.updateContent replaces the complete file collection.
    // Merge once so every local/non-managed file survives.
    githubUpdaterApplyFilesAtomically_(installed);

    const verified = githubUpdaterVerifyInstalled_(installed);
    if (!verified.ok) {
      throw new Error(
        'Post-install verification failed: ' + verified.errors.join('; ') +
        '. A backup exists: ' + backup.getUrl()
      );
    }

    const manifest = {
      repository: preview.repository,
      branch: preview.branch,
      commit: preview.commit,
      installedAt: new Date().toISOString(),
      projectId: preview.projectId,
      backupId: backup.getId(),
      files: installed
    };
    PropertiesService.getScriptProperties().setProperty(
      GITHUB_UPDATER.installedProperty,
      JSON.stringify(manifest)
    );
    PropertiesService.getScriptProperties().deleteProperty(
      GITHUB_UPDATER.previewProperty
    );

    // Prune only after source verification and successful manifest persistence.
    // Cleanup errors are warnings: they must not invalidate a successful install.
    let retentionMessage = '';
    try {
      const cleanup = githubUpdaterPruneBackups_(
        GITHUB_UPDATER.backupRetentionCount,
        backup.getId()
      );
      retentionMessage = cleanup.disabled
        ? '\\nBackup cleanup: disabled (unlimited retention).'
        : '\\nOld backups moved to Drive trash: ' + cleanup.trashed + '.';
    } catch (cleanupError) {
      retentionMessage = '\\nBackup cleanup warning: ' + cleanupError.message;
      Logger.log('GitHub Updater backup cleanup failed: ' + cleanupError.stack);
    }

    ui.alert(
      'VT Rank Tracker · Update Installed',
      'Commit: ' + preview.commit + '\n' +
      'Files updated: ' + installed.length + '\n' +
      'Backup: ' + backup.getUrl() + retentionMessage,
      ui.ButtonSet.OK
    );
  } finally {
    lock.releaseLock();
  }
}


/** Shows the last successful update metadata. */
function showGitHubUpdaterStatus() {
  const raw = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.installedProperty);
  if (!raw) {
    SpreadsheetApp.getUi().alert('No successful updater installation recorded.');
    return;
  }
  const data = JSON.parse(raw);
  SpreadsheetApp.getUi().alert(
    'Last GitHub Update',
    'Branch: ' + data.branch + '\n' +
    'Commit: ' + data.commit + '\n' +
    'Installed: ' + data.installedAt + '\n' +
    'Files: ' + data.files.length + '\n' +
    'Backup ID: ' + data.backupId,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}


/** Builds safe GitHub headers; public repositories need no token. */
function githubUpdaterBuildGitHubHeaders_(accept) {
  const headers = {
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const token = githubUpdaterGetToken_();
  if (token) headers.Authorization = 'Bearer ' + token;
  return headers;
}


/** Authenticated GitHub REST JSON request. */
function githubUpdaterFetchJson_(path) {
  const response = UrlFetchApp.fetch(
    GITHUB_UPDATER.apiBase + path,
    {
      method: 'get',
      headers: githubUpdaterBuildGitHubHeaders_('application/vnd.github+json'),
      muteHttpExceptions: true
    }
  );
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('GitHub API HTTP ' + code + ': ' +
      response.getContentText().slice(0, 500));
  }
  return JSON.parse(response.getContentText());
}


/** Fetches source bytes as UTF-8 text from the pinned commit. */
function githubUpdaterFetchRaw_(commit, path) {
  const url = GITHUB_UPDATER.apiBase + '/repos/' +
    GITHUB_UPDATER.owner + '/' + GITHUB_UPDATER.repository +
    '/contents/' + path.split('/').map(encodeURIComponent).join('/') +
    '?ref=' + encodeURIComponent(commit);
  const response = UrlFetchApp.fetch(url, {
    headers: githubUpdaterBuildGitHubHeaders_('application/vnd.github.raw'),
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  if (code !== 200) {
    throw new Error('Source download failed (' + code + '): ' + path);
  }
  const content = response.getContentText('UTF-8');
  if (Utilities.newBlob(content).getBytes().length > GITHUB_UPDATER.maxFileBytes) {
    throw new Error('Source file exceeds configured size limit: ' + path);
  }
  return content;
}


function githubUpdaterGetToken_() {
  // The repository is public, so a token is optional. A fine-grained
  // read-only token can be configured to increase API rate limits.
  return PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.tokenProperty) || '';
}


/** Returns only source entries from explicitly managed folders. */
function githubUpdaterManagedTree_(entries) {
  return entries.filter(function (entry) {
    return entry.type === 'blob' &&
      githubUpdaterIsManagedPath_(entry.path) &&
      GITHUB_UPDATER.managedExtensions.includes(entry.path.split('.').pop().toLowerCase()) &&
      !GITHUB_UPDATER.excludedFiles.includes(entry.path) &&
      entry.size <= GITHUB_UPDATER.maxFileBytes;
  }).map(function (entry) {
    return { path: entry.path, sha: entry.sha, size: entry.size };
  });
}


/**
 * Extracts only changed managed Apps Script sources from a GitHub comparison.
 */
function githubUpdaterGetManagedChanges_(files) {
  return (files || []).filter(function (file) {
    return file && typeof file.filename === 'string' &&
      githubUpdaterIsManagedPath_(file.filename) &&
      GITHUB_UPDATER.managedExtensions.indexOf(
        file.filename.split('.').pop().toLowerCase()
      ) !== -1;
  }).map(function (file) {
    return {
      filename: file.filename,
      status: String(file.status || 'modified'),
      additions: Number(file.additions || 0),
      deletions: Number(file.deletions || 0),
      changes: Number(file.changes || 0),
      sha: file.sha || ''
    };
  });
}


/** Rejects repository paths that collide after Apps Script flattens folders. */
function githubUpdaterAssertUniqueAppsScriptNames_(files) {
  const seen = {};
  (files || []).forEach(function (file) {
    const name = githubUpdaterParsePath_(file.path).name + '.gs';
    if (seen[name]) {
      throw new Error(
        'Two repository files map to the same Apps Script filename: ' +
        seen[name] + ' and ' + file.path
      );
    }
    seen[name] = file.path;
  });
  return true;
}


function githubUpdaterIsManagedPath_(path) {
  return GITHUB_UPDATER.managedPrefixes.some(function (prefix) {
    return path.indexOf(prefix) === 0;
  });
}


/**
 * Uses Apps Script Projects API to read current file names and contents.
 * Requires script.projects read access in the OAuth grant.
 */
function githubUpdaterGetLocalFiles_() {
  const url = 'https://script.googleapis.com/v1/projects/' +
    encodeURIComponent(ScriptApp.getScriptId()) + '/content';
  const response = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  if (code !== 200) {
    throw new Error(
      'Apps Script Projects API read failed (' + code +
      '). Enable the Apps Script API and grant script.projects access.'
    );
  }
  const body = JSON.parse(response.getContentText());
  return (body.files || []).map(function (file) {
    const source = file.source || '';
    return {
      name: file.name + (file.type === 'SERVER_JS' ? '.gs' :
        file.type === 'HTML' ? '.html' : ''),
      type: file.type,
      source: source,
      sha: githubUpdaterGitBlobSha_(source)
    };
  });
}


/** Reads current source for a managed path that is already identical. */
function githubUpdaterGetExistingSource_(path) {
  const name = githubUpdaterParsePath_(path).name + '.gs';
  const file = githubUpdaterGetLocalFiles_().filter(function (item) {
    return item.name === name;
  })[0];
  if (!file) {
    throw new Error('Expected unchanged local source is missing: ' + path);
  }
  return file.source;
}


/** Exports a complete Drive backup before mutation. */
function githubUpdaterCreateBackup_() {
  const projectId = ScriptApp.getScriptId();
  const folder = githubUpdaterGetBackupFolder_();
  const url = 'https://script.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) + '/content';
  const response = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  const snapshot = response.getContentText();
  const name = GITHUB_UPDATER.backupFilePrefix +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') +
    '.json';
  return folder.createFile(name, snapshot, MimeType.PLAIN_TEXT);
}


function githubUpdaterGetBackupFolder_() {
  const properties = PropertiesService.getScriptProperties();
  const folderId = properties.getProperty(GITHUB_UPDATER.backupFolderProperty);
  if (folderId) {
    try { return DriveApp.getFolderById(folderId); } catch (error) {}
  }
  const iterator = DriveApp.getFoldersByName(GITHUB_UPDATER.backupFolderName);
  const folder = iterator.hasNext()
    ? iterator.next()
    : DriveApp.createFolder(GITHUB_UPDATER.backupFolderName);
  properties.setProperty(GITHUB_UPDATER.backupFolderProperty, folder.getId());
  return folder;
}


/**
 * Moves old updater backups to Drive trash after a successful installation.
 * Only files created by this updater (the dedicated filename prefix) qualify.
 * The newly created backup is always protected, including timestamp ties.
 */
function githubUpdaterPruneBackups_(keepCount, protectedBackupId) {
  const retention = Number(keepCount);
  if (!Number.isInteger(retention) || retention < 0) {
    throw new Error('Backup retention must be a non-negative integer.');
  }
  if (retention === 0) return { disabled: true, scanned: 0, trashed: 0 };

  const folder = githubUpdaterGetBackupFolder_();
  const iterator = folder.getFiles();
  const backups = [];
  while (iterator.hasNext()) {
    const file = iterator.next();
    if (file.getName().indexOf(GITHUB_UPDATER.backupFilePrefix) !== 0) continue;
    backups.push({
      id: file.getId(),
      name: file.getName(),
      dateCreated: file.getDateCreated(),
      file: file
    });
  }

  backups.sort(function (a, b) {
    return b.dateCreated.getTime() - a.dateCreated.getTime();
  });

  const keep = {};
  let kept = 0;
  if (protectedBackupId) {
    keep[protectedBackupId] = true;
    kept = 1;
  }
  for (let i = 0; i < backups.length && kept < retention; i++) {
    if (!keep[backups[i].id]) {
      keep[backups[i].id] = true;
      kept++;
    }
  }

  let trashed = 0;
  backups.forEach(function (backup) {
    if (!keep[backup.id]) {
      backup.file.setTrashed(true);
      trashed++;
    }
  });
  return { disabled: false, scanned: backups.length, kept: kept, trashed: trashed };
}


/**
 * Replaces the project content collection once while preserving every
 * pre-existing file that is not part of the managed source update.
 */
function githubUpdaterApplyFilesAtomically_(updates) {
  const url = 'https://script.googleapis.com/v1/projects/' +
    encodeURIComponent(ScriptApp.getScriptId()) + '/content';
  const read = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (read.getResponseCode() !== 200) {
    throw new Error('Project preflight failed: HTTP ' + read.getResponseCode());
  }

  const current = JSON.parse(read.getContentText());
  const merged = {};
  (current.files || []).forEach(function (file) { merged[file.name] = file; });

  updates.forEach(function (update) {
    const parsed = githubUpdaterParsePath_(update.name);
    merged[parsed.name] = {
      name: parsed.name,
      type: parsed.type,
      source: update.source
    };
  });

  const previewRaw = PropertiesService.getScriptProperties()
    .getProperty(GITHUB_UPDATER.previewProperty);
  const preview = JSON.parse(previewRaw);
  const branch = githubUpdaterFetchJson_(
    '/repos/' + GITHUB_UPDATER.owner + '/' +
    GITHUB_UPDATER.repository + '/branches/' +
    encodeURIComponent(preview.branch)
  );
  if (!branch.commit || branch.commit.sha !== preview.commit) {
    throw new Error('Remote branch moved after preview; update aborted.');
  }

  const write = UrlFetchApp.fetch(url, {
    method: 'put',
    contentType: 'application/json',
    payload: JSON.stringify({
      files: Object.keys(merged).map(function (key) { return merged[key]; })
    }),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (write.getResponseCode() < 200 || write.getResponseCode() >= 300) {
    throw new Error('Apps Script update failed (' + write.getResponseCode() +
      '): ' + write.getContentText().slice(0, 500));
  }
}


/** Converts repository paths to Apps Script name/type. */
function githubUpdaterParsePath_(path) {
  const filename = path.substring(path.lastIndexOf('/') + 1);
  const extension = filename.split('.').pop().toLowerCase();
  const types = { gs: 'SERVER_JS', html: 'HTML' };
  if (!types[extension]) throw new Error('Unsupported managed file: ' + path);
  return {
    name: filename.replace(/\.[^.]+$/, ''),
    type: types[extension]
  };
}


/** Reads back the project after all updates and compares exact file hashes. */
function githubUpdaterVerifyInstalled_(expected) {
  const actual = githubUpdaterGetLocalFiles_();
  const byName = {};
  actual.forEach(function (file) { byName[file.name] = file; });
  const errors = [];
  expected.forEach(function (file) {
    const localName = githubUpdaterParsePath_(file.name).name + '.gs';
    const found = byName[localName];
    if (!found) errors.push('missing ' + file.name + ' (' + localName + ')');
    else if (githubUpdaterSha256_(found.source) !== file.sha256) {
      errors.push('content mismatch ' + file.name);
    }
  });
  return { ok: errors.length === 0, errors: errors };
}


/** Computes Git's SHA-1 blob hash, matching GitHub tree blob SHAs. */
function githubUpdaterGitBlobSha_(text) {
  const bytes = Utilities.newBlob(text).getBytes();
  const header = Utilities.newBlob('blob ' + bytes.length + '\0').getBytes();
  const joined = header.concat(bytes);
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, joined)
    .map(function (byte) {
      const unsigned = byte < 0 ? byte + 256 : byte;
      return ('0' + unsigned.toString(16)).slice(-2);
    }).join('');
}


/** SHA-256 for post-write read-back checks. */
function githubUpdaterSha256_(text) {
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  ).map(function (byte) {
    const unsigned = byte < 0 ? byte + 256 : byte;
    return ('0' + unsigned.toString(16)).slice(-2);
  }).join('');
}
