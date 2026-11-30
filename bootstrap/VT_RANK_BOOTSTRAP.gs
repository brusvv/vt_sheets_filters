/**
 * VT Rank Tracker — one-time bootstrap for a NEW, empty, spreadsheet-bound
 * Apps Script project. If files already exist, it asks before replacing them.
 *
 * Copy this file into the target Apps Script project as VT_RANK_BOOTSTRAP.gs,
 * save, then run vtRankTrackerBootstrap() once from the Apps Script editor.
 *
 * This file intentionally has no dependency on the main project. On success
 * it installs the managed source set and removes itself from the project.
 */
var VT_RANK_BOOTSTRAP_MARKER = "VT_RANK_TRACKER_BOOTSTRAP_V1";
var VT_RANK_BOOTSTRAP_CONFIG = Object.freeze({
  owner: "brusvv",
  repository: "vt_sheets_filters",
  defaultBranch: "github-updater",
  apiBase: "https://api.github.com",
  // Optional GitHub fine-grained PAT. Keep blank to use unauthenticated public access.
  // Recommended token permissions: Contents: Read-only for this repository.
  githubToken: "",
  managedPrefixes: [
    "config/", "core/", "filtering/", "performance/",
    "rankscroller/", "scenarios/", "sorting/"
  ],
  maxFileBytes: 250000,
  minimumSourceFiles: 20,
  backupFolderName: "VT Rank Tracker Backups",
  installedProperty: "GITHUB_UPDATER_INSTALLED_MANIFEST",
  selectedBranchProperty: "GITHUB_UPDATER_SELECTED_BRANCH"
});


/**
 * Installation flow. Existing project files are replaced only after an
 * explicit confirmation and are backed up before the write.
 */
function vtRankTrackerBootstrap() {
  var ui = SpreadsheetApp.getUi();
  var startedAt = new Date();
  var writeAttempted = false;
  var backupFile = null;
  var originalContent = null;
  var originalFingerprint = "";

  try {
    var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    if (!spreadsheet) {
      throw new Error("Проект не привязан к Google Sheets. Открой Apps Script из целевой таблицы.");
    }

    var branchAnswer = ui.prompt(
      "VT Rank Tracker · первичная установка",
      "GitHub branch (по умолчанию: " + VT_RANK_BOOTSTRAP_CONFIG.defaultBranch + ")",
      ui.ButtonSet.OK_CANCEL
    );
    if (branchAnswer.getSelectedButton() !== ui.Button.OK) {
      return { status: "CANCELLED", write_performed: false };
    }
    var branch = String(branchAnswer.getResponseText() || "").trim() ||
      VT_RANK_BOOTSTRAP_CONFIG.defaultBranch;
    vtRankBootstrapValidateBranch_(branch);

    var scriptId = String(ScriptApp.getScriptId() || "");
    if (!scriptId) throw new Error("Не удалось определить Apps Script ID.");

    originalContent = vtRankBootstrapGetProjectContent_(scriptId);
    var existingProjectFiles = vtRankBootstrapInspectExistingFiles_(originalContent.files || []);
    originalFingerprint = vtRankBootstrapFingerprint_(originalContent.files || []);

    if (existingProjectFiles.length) {
      var existingNames = existingProjectFiles.slice(0, 20).map(function (file) {
        return "• " + file.name + (file.type ? " (" + file.type + ")" : "");
      });
      if (existingProjectFiles.length > 20) {
        existingNames.push("… и ещё " + (existingProjectFiles.length - 20) + " файлов");
      }
      var overwriteAnswer = ui.alert(
        "VT Rank Tracker · найден существующий проект",
        "В Apps Script уже есть файлы проекта:\n\n" +
          existingNames.join("\n") +
          "\n\nПерезаписать проект исходниками из выбранной ветки GitHub?\n\n" +
          "При согласии все перечисленные файлы будут заменены или удалены. " +
          "appsscript.json будет сохранён. Перед записью bootstrap создаст резервную копию.",
        ui.ButtonSet.YES_NO
      );
      if (overwriteAnswer !== ui.Button.YES) {
        ui.alert(
          "VT Rank Tracker · установка отменена",
          "Проект не изменён. Для обновления существующей установки используй GitHub Updater.",
          ui.ButtonSet.OK
        );
        return { status: "CANCELLED", write_performed: false, reason: "EXISTING_PROJECT_NOT_OVERWRITTEN" };
      }
    }

    var branchData = vtRankBootstrapFetchJson_(
      "/repos/" + VT_RANK_BOOTSTRAP_CONFIG.owner + "/" +
      VT_RANK_BOOTSTRAP_CONFIG.repository + "/branches/" +
      encodeURIComponent(branch)
    );
    var commit = branchData && branchData.commit && branchData.commit.sha;
    if (!/^[a-f0-9]{40}$/i.test(String(commit || ""))) {
      throw new Error("GitHub не вернул полный commit SHA для ветки " + branch + ".");
    }

    var tree = vtRankBootstrapFetchJson_(
      "/repos/" + VT_RANK_BOOTSTRAP_CONFIG.owner + "/" +
      VT_RANK_BOOTSTRAP_CONFIG.repository + "/git/trees/" + commit + "?recursive=1"
    );
    if (tree.truncated) throw new Error("GitHub вернул усечённое дерево файлов. Установка остановлена.");

    var sourceEntries = vtRankBootstrapSelectSourceFiles_(tree.tree || []);
    if (sourceEntries.length < VT_RANK_BOOTSTRAP_CONFIG.minimumSourceFiles) {
      throw new Error("Ветка содержит подозрительно мало исходников: " + sourceEntries.length + ".");
    }
    vtRankBootstrapAssertRequiredFiles_(sourceEntries);

    var downloaded = vtRankBootstrapDownloadAndVerify_(commit, sourceEntries);
    var previewLines = [
      "Таблица: " + spreadsheet.getName(),
      "Spreadsheet ID: " + spreadsheet.getId(),
      "Apps Script ID: " + scriptId,
      "Ветка: " + branch,
      "Commit: " + commit,
      "Будет создано исходников: " + downloaded.length,
      "",
      "Будут сохранены настройки appsscript.json.",
      "Bootstrap-файл будет удалён после успешной установки.",
      existingProjectFiles.length
        ? "Файлы существующего проекта будут заменены; appsscript.json сохранится."
        : "Другие файлы приложения не обнаружены.",
      "",
      "Продолжить установку?"
    ];
    var answer = ui.alert(
      "VT Rank Tracker · Preview установки",
      previewLines.join("\n"),
      ui.ButtonSet.YES_NO
    );
    if (answer !== ui.Button.YES) {
      return { status: "CANCELLED", write_performed: false, branch: branch, commit: commit };
    }

    // Recheck the selected branch and the target project after the dialog.
    var latestBranch = vtRankBootstrapFetchJson_(
      "/repos/" + VT_RANK_BOOTSTRAP_CONFIG.owner + "/" +
      VT_RANK_BOOTSTRAP_CONFIG.repository + "/branches/" +
      encodeURIComponent(branch)
    );
    if (!latestBranch.commit || latestBranch.commit.sha !== commit) {
      throw new Error("Ветка GitHub изменилась после Preview. Повтори bootstrap.");
    }

    var immediatelyBeforeWrite = vtRankBootstrapGetProjectContent_(scriptId);
    if (vtRankBootstrapFingerprint_(immediatelyBeforeWrite.files || []) !== originalFingerprint) {
      throw new Error("Apps Script проект изменился после Preview. Установка отменена.");
    }

    backupFile = vtRankBootstrapCreateAndVerifyBackup_(originalContent, scriptId);
    var targetFiles = downloaded.map(function (item) {
      return { name: item.appsScriptName, type: "SERVER_JS", source: item.source };
    });

    // Preserve the actual project manifest; do not import repository settings
    // or silently change OAuth scopes, timezone, runtime or deployment settings.
    (originalContent.files || []).forEach(function (file) {
      if (file.type === "JSON" && file.name === "appsscript") targetFiles.push(file);
    });

    writeAttempted = true;
    vtRankBootstrapUpdateProjectContent_(scriptId, targetFiles);

    var after = vtRankBootstrapGetProjectContent_(scriptId);
    var verification = vtRankBootstrapVerifyInstalled_(after.files || [], downloaded);
    if (!verification.ok) {
      throw new Error("Проверка после записи не пройдена: " + verification.errors.join("; "));
    }

    PropertiesService.getScriptProperties().setProperty(
      VT_RANK_BOOTSTRAP_CONFIG.installedProperty,
      JSON.stringify({
        repository: VT_RANK_BOOTSTRAP_CONFIG.owner + "/" + VT_RANK_BOOTSTRAP_CONFIG.repository,
        branch: branch,
        commit: commit,
        installedAt: new Date().toISOString(),
        projectId: scriptId,
        backupId: backupFile.getId(),
        files: downloaded.map(function (item) { return { name: item.path, sha256: item.sha256 }; })
      })
    );
    PropertiesService.getScriptProperties().setProperty(
      VT_RANK_BOOTSTRAP_CONFIG.selectedBranchProperty, branch
    );

    var success = {
      status: "INSTALLED",
      write_performed: true,
      branch: branch,
      commit: commit,
      file_count: downloaded.length,
      backup_id: backupFile.getId(),
      backup_url: backupFile.getUrl(),
      elapsed_ms: new Date().getTime() - startedAt.getTime()
    };
    ui.alert(
      "VT Rank Tracker · установка завершена",
      "Создано файлов: " + downloaded.length + "\n" +
      "Ветка: " + branch + "\n" +
      "Commit: " + commit + "\n\n" +
      "Резервная копия: " + backupFile.getUrl() + "\n\n" +
      "Перезагрузи таблицу. Дальнейшие обновления доступны в меню GitHub Updater.",
      ui.ButtonSet.OK
    );
    return success;

  } catch (error) {
    var rollbackStatus = "NOT_REQUIRED";
    if (writeAttempted && originalContent) {
      try {
        vtRankBootstrapUpdateProjectContent_(
          String(ScriptApp.getScriptId() || ""),
          originalContent.files || []
        );
        var restored = vtRankBootstrapGetProjectContent_(String(ScriptApp.getScriptId() || ""));
        if (vtRankBootstrapFingerprint_(restored.files || []) !== originalFingerprint) {
          throw new Error("Содержимое после восстановительной записи не совпало с исходным.");
        }
        rollbackStatus = "RESTORED";
      } catch (rollbackError) {
        rollbackStatus = "RESTORE_FAILED: " +
          String(rollbackError && rollbackError.message || rollbackError);
      }
    }

    var message = String(error && error.message || error) +
      "\n\nBootstrap write: " + (writeAttempted ? "attempted" : "not attempted") +
      "\nRecovery: " + rollbackStatus +
      (backupFile ? "\nBackup: " + backupFile.getUrl() : "");
    try { ui.alert("VT Rank Tracker · ошибка установки", message, ui.ButtonSet.OK); }
    catch (ignoreUi) { Logger.log(message); }
    return {
      status: "FAILED",
      write_performed: writeAttempted,
      recovery: rollbackStatus,
      backup_id: backupFile ? backupFile.getId() : "",
      error: String(error && error.message || error)
    };
  }
}


/** Only a new project containing this bootstrap file and manifest is accepted. */
/**
 * Validate the bootstrap and manifest, then return every other project file.
 * These files are shown to the user before an explicit destructive overwrite.
 */
function vtRankBootstrapInspectExistingFiles_(files) {
  var scripts = files.filter(function (file) { return file.type === "SERVER_JS"; });
  var bootstrapFiles = scripts.filter(function (file) {
    return String(file.source || "").indexOf(VT_RANK_BOOTSTRAP_MARKER) !== -1;
  });
  if (bootstrapFiles.length !== 1) {
    throw new Error(
      "Bootstrap-файл не распознан или найдено несколько его копий. " +
      "Назови файл VT_RANK_BOOTSTRAP.gs и проверь его содержимое."
    );
  }

  var manifests = files.filter(function (file) {
    return file.type === "JSON" && file.name === "appsscript";
  });
  if (manifests.length !== 1) {
    throw new Error("Нужен ровно один appsscript.json. Включи манифест проекта и повтори.");
  }

  return files.filter(function (file) {
    return file !== bootstrapFiles[0] &&
      !(file.type === "JSON" && file.name === "appsscript");
  });
}


function vtRankBootstrapValidateBranch_(branch) {
  if (!branch || branch.length > 200 || branch.charAt(0) === "-" ||
      branch.indexOf("..") !== -1 || /[\s~^:?*\[\]\\]/.test(branch) ||
      branch.indexOf("@{") !== -1 || branch.indexOf("\\") !== -1) {
    throw new Error("Некорректное имя GitHub branch: " + branch);
  }
}


function vtRankBootstrapSelectSourceFiles_(entries) {
  var prefixes = VT_RANK_BOOTSTRAP_CONFIG.managedPrefixes;
  var selected = entries.filter(function (entry) {
    return entry && entry.type === "blob" &&
      prefixes.some(function (prefix) { return entry.path.indexOf(prefix) === 0; }) &&
      /\.gs$/i.test(entry.path) &&
      Number(entry.size) <= VT_RANK_BOOTSTRAP_CONFIG.maxFileBytes;
  }).map(function (entry) {
    var basename = entry.path.substring(entry.path.lastIndexOf("/") + 1);
    return {
      path: entry.path,
      sha: entry.sha,
      size: Number(entry.size),
      appsScriptName: basename.replace(/\.gs$/i, "")
    };
  });

  var names = {};
  selected.forEach(function (entry) {
    if (names[entry.appsScriptName]) {
      throw new Error(
        "Два GitHub файла имеют одинаковое имя Apps Script: " +
        names[entry.appsScriptName] + " и " + entry.path
      );
    }
    names[entry.appsScriptName] = entry.path;
  });
  return selected;
}


function vtRankBootstrapAssertRequiredFiles_(files) {
  var paths = {};
  files.forEach(function (file) { paths[file.path] = true; });
  [
    "config/config.gs",
    "core/triggers.gs",
    "core/githubUpdater.gs",
    "filtering/filters.gs",
    "rankscroller/rankScroller.gs"
  ].forEach(function (path) {
    if (!paths[path]) throw new Error("В выбранной ветке отсутствует обязательный файл: " + path);
  });
}


function vtRankBootstrapDownloadAndVerify_(commit, entries) {
  var requests = entries.map(function (entry) {
    var url = VT_RANK_BOOTSTRAP_CONFIG.apiBase + "/repos/" +
      VT_RANK_BOOTSTRAP_CONFIG.owner + "/" + VT_RANK_BOOTSTRAP_CONFIG.repository +
      "/contents/" + entry.path.split("/").map(encodeURIComponent).join("/") +
      "?ref=" + encodeURIComponent(commit);
    return {
      url: url,
      method: "get",
      headers: (function () {
        var headers = { Accept: "application/vnd.github.raw" };
        if (VT_RANK_BOOTSTRAP_CONFIG.githubToken) {
          headers.Authorization = "Bearer " + VT_RANK_BOOTSTRAP_CONFIG.githubToken;
        }
        return headers;
      })(),
      muteHttpExceptions: true,
      followRedirects: false
    };
  });

  var responses = [];
  for (var offset = 0; offset < requests.length; offset += 10) {
    var batch = requests.slice(offset, offset + 10);
    var result = typeof UrlFetchApp.fetchAll === "function"
      ? UrlFetchApp.fetchAll(batch)
      : batch.map(function (request) { return UrlFetchApp.fetch(request.url, request); });
    if (!Array.isArray(result) || result.length !== batch.length) {
      throw new Error("GitHub вернул неполный набор файлов.");
    }
    Array.prototype.push.apply(responses, result);
  }

  return entries.map(function (entry, index) {
    var response = responses[index];
    if (Number(response.getResponseCode()) !== 200) {
      var responseBody = String(response.getContentText() || "");
      var rateLimitHint = Number(response.getResponseCode()) === 403 &&
        /rate limit exceeded/i.test(responseBody)
        ? (VT_RANK_BOOTSTRAP_CONFIG.githubToken
          ? " Проверь GitHub token и его доступ к репозиторию."
          : " Добавь GitHub fine-grained PAT в githubToken (Contents: Read-only) или повтори позже.")
        : "";
      throw new Error("Не удалось скачать " + entry.path + ": HTTP " +
        response.getResponseCode() + " — " + responseBody.slice(0, 500) + rateLimitHint);
    }
    var source = String(response.getContentText("UTF-8") || "");
    var size = Utilities.newBlob(source).getBytes().length;
    var sha = vtRankBootstrapGitBlobSha_(source);
    if (size !== entry.size || sha !== String(entry.sha).toLowerCase()) {
      throw new Error("Git blob SHA/размер не совпал: " + entry.path);
    }
    return {
      path: entry.path,
      appsScriptName: entry.appsScriptName,
      source: source,
      size: size,
      sha256: vtRankBootstrapSha256_(source)
    };
  });
}


function vtRankBootstrapGetProjectContent_(scriptId) {
  if (!scriptId) {
    throw new Error("Apps Script Projects API GET: пустой Script ID.");
  }

  var token = ScriptApp.getOAuthToken();
  if (!token) {
    throw new Error("Apps Script Projects API GET: не удалось получить OAuth access token.");
  }

  var url = "https://script.googleapis.com/v1/projects/" +
    encodeURIComponent(scriptId) + "/content";
  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json"
    },
    muteHttpExceptions: true
  });

  var code = Number(response.getResponseCode());
  var body = String(response.getContentText() || "");

  if (code !== 200) {
    var details = body;
    try {
      var parsedError = JSON.parse(body);
      if (parsedError && parsedError.error) {
        details = JSON.stringify(parsedError.error);
      }
    } catch (ignoreJsonError) {
      // Preserve the raw response when Google does not return JSON.
    }

    var requestId = "";
    try {
      var headers = response.getAllHeaders();
      requestId = headers["x-guploader-uploadid"] ||
        headers["x-request-id"] || headers["x-google-gfe-request-trace"] || "";
    } catch (ignoreHeaders) {
      // Response headers are diagnostic only and are not available in every runtime.
    }

    throw new Error(
      "Apps Script Projects API GET failed." +
      "\nHTTP: " + code +
      "\nScript ID: " + scriptId +
      "\nEndpoint: " + url +
      (requestId ? "\nGoogle request ID: " + requestId : "") +
      "\nGoogle response: " + details.slice(0, 3000)
    );
  }

  var result;
  try {
    result = JSON.parse(body);
  } catch (parseError) {
    throw new Error(
      "Apps Script Projects API GET вернул HTTP 200, но некорректный JSON: " +
      String(parseError && parseError.message || parseError) +
      "\nResponse: " + body.slice(0, 1000)
    );
  }

  if (!result || !Array.isArray(result.files)) {
    throw new Error(
      "Apps Script Projects API GET: в ответе отсутствует массив files[]." +
      "\nGoogle response: " + body.slice(0, 1500)
    );
  }

  return result;
}


function vtRankBootstrapUpdateProjectContent_(scriptId, files) {
  var url = "https://script.googleapis.com/v1/projects/" +
    encodeURIComponent(scriptId) + "/content";
  var response = UrlFetchApp.fetch(url, {
    method: "put",
    contentType: "application/json",
    payload: JSON.stringify({ files: files }),
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (Number(response.getResponseCode()) < 200 || Number(response.getResponseCode()) >= 300) {
    throw new Error(
      "Apps Script Projects API update failed: HTTP " + response.getResponseCode() +
      " — " + String(response.getContentText() || "").slice(0, 500)
    );
  }
}


function vtRankBootstrapCreateAndVerifyBackup_(content, scriptId) {
  var folderIterator = DriveApp.getFoldersByName(VT_RANK_BOOTSTRAP_CONFIG.backupFolderName);
  var folder = folderIterator.hasNext()
    ? folderIterator.next()
    : DriveApp.createFolder(VT_RANK_BOOTSTRAP_CONFIG.backupFolderName);
  var snapshot = JSON.stringify({
    format: "vt-rank-tracker-bootstrap-backup/v1",
    script_id: scriptId,
    created_at: new Date().toISOString(),
    content: content
  });
  var fileName = "VT-Rank-Tracker-Bootstrap-" +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd-HHmmss") + ".json";
  var file = folder.createFile(fileName, snapshot, MimeType.PLAIN_TEXT);
  var readBack = file.getBlob().getDataAsString("UTF-8");
  if (readBack !== snapshot) {
    throw new Error("Drive backup не прошёл проверку чтением.");
  }
  var parsed = JSON.parse(readBack);
  if (parsed.script_id !== scriptId || !parsed.content || !Array.isArray(parsed.content.files)) {
    throw new Error("Drive backup имеет некорректную структуру.");
  }
  return file;
}


function vtRankBootstrapFingerprint_(files) {
  var normalized = (files || []).map(function (file) {
    return {
      name: String(file.name || ""),
      type: String(file.type || ""),
      sha256: vtRankBootstrapSha256_(String(file.source || ""))
    };
  }).sort(function (a, b) {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  return vtRankBootstrapSha256_(JSON.stringify(normalized));
}


function vtRankBootstrapVerifyInstalled_(files, expected) {
  var byName = {};
  (files || []).forEach(function (file) { byName[file.name] = file; });
  var errors = [];
  expected.forEach(function (item) {
    var actual = byName[item.appsScriptName];
    if (!actual) errors.push("missing " + item.path);
    else if (vtRankBootstrapSha256_(String(actual.source || "")) !== item.sha256) {
      errors.push("content mismatch " + item.path);
    }
  });
  if (!(files || []).some(function (file) {
    return file.type === "JSON" && file.name === "appsscript";
  })) errors.push("appsscript.json missing after install");
  if ((files || []).length !== expected.length + 1) {
    errors.push("unexpected project file count: expected " + (expected.length + 1) +
      ", got " + (files || []).length);
  }
  if ((files || []).some(function (file) {
    return file.type === "SERVER_JS" &&
      String(file.source || "").indexOf(VT_RANK_BOOTSTRAP_MARKER) !== -1;
  })) errors.push("bootstrap file was not removed after install");
  return { ok: errors.length === 0, errors: errors };
}


function vtRankBootstrapGitBlobSha_(source) {
  var bytes = Utilities.newBlob(source).getBytes();
  var header = Utilities.newBlob("blob " + bytes.length + "\0").getBytes();
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_1,
    header.concat(bytes)
  );
  return digest.map(function (byte) {
    var value = byte < 0 ? byte + 256 : byte;
    return ("0" + value.toString(16)).slice(-2);
  }).join("");
}


function vtRankBootstrapSha256_(source) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(source),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (byte) {
    var value = byte < 0 ? byte + 256 : byte;
    return ("0" + value.toString(16)).slice(-2);
  }).join("");
}


function vtRankBootstrapFetchJson_(path) {
  var headers = { Accept: "application/vnd.github+json" };
  if (VT_RANK_BOOTSTRAP_CONFIG.githubToken) {
    headers.Authorization = "Bearer " + VT_RANK_BOOTSTRAP_CONFIG.githubToken;
  }
  var response = UrlFetchApp.fetch(VT_RANK_BOOTSTRAP_CONFIG.apiBase + path, {
    method: "get",
    headers: headers,
    muteHttpExceptions: true,
    followRedirects: false
  });
  var code = Number(response.getResponseCode());
  var responseBody = String(response.getContentText() || "");
  if (code !== 200) {
    var hint = "";
    if (code === 403 && /rate limit exceeded/i.test(responseBody)) {
      hint = VT_RANK_BOOTSTRAP_CONFIG.githubToken
        ? "\\nGitHub отклонил запрос даже с токеном. Проверь срок действия токена и его доступ к репозиторию."
        : "\\nЛимит публичного API исчерпан. Добавь GitHub fine-grained PAT в githubToken (Contents: Read-only) или повтори позже.";
    }
    throw new Error("GitHub API HTTP " + code + ": " +
      responseBody.slice(0, 1000) + hint);
  }
  try {
    return JSON.parse(responseBody);
  } catch (error) {
    throw new Error("GitHub API вернул некорректный JSON для " + path + ".");
  }
}
