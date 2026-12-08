import { appHome, layout, readTextFile, setShared, shared, writeTextFile } from "herdr";
import { readTokscaleSettings, updateTokscaleSettings } from "./settings.js";

const OWNER = "janjusti";
const REPOSITORY = "herdr-tokscale";
const BRANCH = "main";
const STATE_KEY = "tokscale.update-state";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 60 * 1000;
const SNOOZE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12 * 1000;
const CHECKING_STALE_MS = 30 * 1000;

// Keep this list in sync with publication/tokscale/package.json.
const MOD_FILES = ["main.js", "quota.js", "rows.js", "settings.js", "status.js", "update.js", "version.json", "mod.json"];

function containsMod(node, name) {
  if (node?.type === "block" && node?.content?.mod === name) return true;
  return (node?.children ?? []).some((child) => containsMod(child, name));
}

function localModName() {
  return containsMod(layout(), "custom-tokscale") ? "custom-tokscale" : "tokscale";
}

function readState() {
  const value = shared(STATE_KEY);
  if (value && typeof value === "object") return value;
  try {
    const legacy = JSON.parse(localStorage.getItem(STATE_KEY) ?? "null");
    if (!legacy || typeof legacy !== "object") return {};
    setShared(STATE_KEY, legacy);
    return legacy;
  } catch {
    return {};
  }
}

function saveState(patch) {
  const next = { ...readState(), ...patch };
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch {
    // The update check still works for this session if storage is unavailable.
  }
  setShared(STATE_KEY, next);
  return next;
}

function stateForView(state = readState(), now = Date.now()) {
  return {
    ...state,
    snoozed: Boolean(
      state.status === "available"
      && state.availableVersion
      && state.snoozedVersion === state.availableVersion
      && state.snoozedUntil > now,
    ),
  };
}

export function readTokscaleUpdateState() {
  return stateForView();
}

export function readTokscaleUpdateMode() {
  return readTokscaleSettings().updates.mode;
}

export function setTokscaleUpdateMode(mode) {
  if (mode !== "manual" && mode !== "automatic") {
    throw new Error("Unknown Tokscale update mode.");
  }
  updateTokscaleSettings({ updates: { mode } });
  return mode;
}

export function beginTokscaleUpdateCheck() {
  const state = readState();
  const now = Date.now();
  const checking = state.status === "checking"
    && now - (state.checkedAt ?? 0) < CHECKING_STALE_MS;
  const installing = state.status === "installing"
    && now - (state.installStartedAt ?? 0) < CHECKING_STALE_MS;
  if (checking || installing) return false;
  saveState({
    status: "checking",
    checkedAt: now,
    error: null,
    errorKind: null,
    retryAt: 0,
  });
  return true;
}

export function failTokscaleUpdate(stage, error) {
  const now = Date.now();
  const previous = readState();
  return stateForView(saveState({
    status: stage === "install" && previous.availableSha ? "available" : "error",
    checkedAt: now,
    retryAt: now + RETRY_INTERVAL_MS,
    errorKind: stage,
    error: String(error?.message ?? error).slice(0, 180),
    installStartedAt: 0,
  }));
}

async function fetchResponse(url, cx, headers = {}) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = cx.timer.after(REQUEST_TIMEOUT_MS, () => reject(new Error("Request timed out.")));
  });
  try {
    const response = await Promise.race([fetch(url, {
      headers: { "User-Agent": "Tokscale-Herdr-Update-Checker", ...headers },
    }), timeout]);
    if (!response.ok) {
      const detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 140);
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    return response;
  } finally {
    timer?.cancel();
  }
}

async function latestCommit(cx) {
  const url = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/commits/${BRANCH}`;
  const response = await fetchResponse(url, cx, {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  const commit = await response.json();
  if (!/^[0-9a-f]{40}$/i.test(commit?.sha ?? "")) {
    throw new Error("GitHub returned an invalid commit ID.");
  }
  return commit.sha.toLowerCase();
}

async function readRemoteFiles(sha, cx) {
  const entries = await Promise.all(MOD_FILES.map(async (name) => {
    const url = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/${sha}/mods/tokscale/${name}`;
    const response = await fetchResponse(url, cx);
    const content = await response.text();
    if (content.length > 1024 * 1024) throw new Error(`${name} is larger than 1 MiB.`);
    return [name, content];
  }));
  return Object.fromEntries(entries);
}

async function readLocalFiles(modName = localModName()) {
  const root = `${appHome()}/mods/${modName}`;
  const entries = await Promise.all(MOD_FILES.map(async (name) => [
    name,
    await readTextFile(`${root}/${name}`),
  ]));
  return Object.fromEntries(entries);
}

function parseVersion(text, source) {
  let value;
  try {
    value = JSON.parse(text ?? "null")?.version;
  } catch {
    throw new Error(`${source} has invalid version metadata.`);
  }
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+$/.test(value)) {
    throw new Error(`${source} must declare a numeric x.y.z version.`);
  }
  return value;
}

function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

async function readLocalVersion(modName = localModName()) {
  const path = `${appHome()}/mods/${modName}/version.json`;
  const text = await readTextFile(path);
  return text === null ? "0.0.0" : parseVersion(text, "Local mod");
}

async function readRemoteVersion(sha, cx) {
  const url = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/${sha}/mods/tokscale/version.json`;
  const response = await fetchResponse(url, cx);
  return parseVersion(await response.text(), "Published mod");
}

function canSkipCheck(state, now, force) {
  if (force) return false;
  if (state.status === "installing") {
    return now - (state.installStartedAt ?? 0) < CHECKING_STALE_MS;
  }
  if (state.status === "checking" && now - (state.checkedAt ?? 0) < CHECKING_STALE_MS) return true;
  if (state.error) return now < (state.retryAt ?? 0);
  if (state.status === "available" && now < (state.snoozedUntil ?? 0)
      && state.snoozedVersion === state.availableVersion) return true;
  return Boolean(state.checkedAt && now - state.checkedAt < CHECK_INTERVAL_MS);
}

export function shouldCheckTokscaleUpdate() {
  return !canSkipCheck(readState(), Date.now(), false);
}

export async function checkTokscaleUpdate(cx, { force = false, claimed = false } = {}) {
  const previous = readState();
  const now = Date.now();
  const modName = localModName();
  if (!claimed && canSkipCheck(previous, now, force)) return stateForView(previous, now);

  if (!claimed) {
    saveState({
      status: "checking",
      checkedAt: now,
      error: null,
      errorKind: null,
      retryAt: 0,
    });
  }
  try {
    const latestSha = await latestCommit(cx);
    const [localVersion, latestVersion] = await Promise.all([
      readLocalVersion(modName),
      latestSha === previous.latestSha && previous.latestVersion
        ? Promise.resolve(previous.latestVersion)
        : readRemoteVersion(latestSha, cx),
    ]);
    if (compareVersions(latestVersion, localVersion) <= 0) {
      return stateForView(saveState({
        status: "current",
        checkedAt: now,
        localVersion,
        latestVersion,
        latestSha,
        installedSha: compareVersions(latestVersion, localVersion) === 0 ? latestSha : previous.installedSha,
        availableSha: null,
        availableVersion: null,
        snoozedVersion: null,
        snoozedUntil: 0,
        error: null,
        errorKind: null,
      }));
    }

    const sameDeferredUpdate = !force && previous.snoozedVersion === latestVersion;
    return stateForView(saveState({
      status: "available",
      checkedAt: now,
      localVersion,
      latestVersion,
      latestSha,
      availableSha: latestSha,
      availableVersion: latestVersion,
      snoozedVersion: sameDeferredUpdate ? previous.snoozedVersion : null,
      snoozedUntil: sameDeferredUpdate ? previous.snoozedUntil : 0,
      error: null,
      errorKind: null,
    }));
  } catch (error) {
    const message = String(error?.message ?? error).slice(0, 180);
    return stateForView(saveState({
      status: previous.availableSha ? "available" : "error",
      checkedAt: now,
      retryAt: now + RETRY_INTERVAL_MS,
      errorKind: "check",
      error: message,
    }));
  }
}

export function deferTokscaleUpdate() {
  const state = readState();
  if (!state.availableSha) return stateForView(state);
  return stateForView(saveState({
    status: "available",
    snoozedVersion: state.availableVersion,
    snoozedUntil: Date.now() + SNOOZE_INTERVAL_MS,
  }));
}

export async function installTokscaleUpdate(cx) {
  const previous = readState();
  const now = Date.now();
  const modName = localModName();
  if (previous.status === "installing"
      && now - (previous.installStartedAt ?? 0) < CHECKING_STALE_MS) {
    return stateForView(previous, now);
  }
  const currentView = stateForView(previous, now);
  if (previous.status !== "available" || currentView.snoozed) return currentView;
  const sha = previous.availableSha;
  if (!/^[0-9a-f]{40}$/i.test(sha ?? "")) {
    const error = new Error("There is no verified update to install.");
    failTokscaleUpdate("install", error);
    throw error;
  }

  saveState({ status: "installing", installStartedAt: now, error: null, errorKind: null });
  try {
    const [localFiles, remoteFiles] = await Promise.all([
      readLocalFiles(modName),
      readRemoteFiles(sha, cx),
    ]);
    const version = parseVersion(remoteFiles["version.json"], "Published mod");
    if (version !== previous.availableVersion) {
      throw new Error("The published mod version changed after the update check. Check again before installing.");
    }
    const changedFiles = MOD_FILES.filter((name) => localFiles[name] !== remoteFiles[name]);
    if (!changedFiles.length) {
      return stateForView(saveState({
        status: "current",
        checkedAt: Date.now(),
        localVersion: version,
        latestVersion: version,
        installedSha: sha,
        latestSha: sha,
        availableSha: null,
        availableVersion: null,
        snoozedVersion: null,
        snoozedUntil: 0,
        retryAt: 0,
        installStartedAt: 0,
        error: null,
        errorKind: null,
      }));
    }

    const root = `${appHome()}/mods/${modName}`;
    const results = await Promise.allSettled(changedFiles.map((name) =>
      writeTextFile(`${root}/${name}`, remoteFiles[name], localFiles[name])));
    const successfulFiles = changedFiles.filter((_, index) => results[index].status === "fulfilled");
    const failed = results.find((result) => result.status === "rejected");
    if (failed) {
      const rollback = await Promise.allSettled(successfulFiles.map((name) =>
        writeTextFile(`${root}/${name}`, localFiles[name], remoteFiles[name])));
      const rollbackFailed = rollback.some((result) => result.status === "rejected");
      const message = String(failed.reason?.message ?? failed.reason).slice(0, 140);
      const error = rollbackFailed
        ? `Update was interrupted and could not fully roll back: ${message}`
        : `Update could not be applied; local files were restored: ${message}`;
      saveState({
        status: "available",
        checkedAt: Date.now(),
        retryAt: Date.now() + RETRY_INTERVAL_MS,
        installStartedAt: 0,
        errorKind: "install",
        error,
      });
      throw new Error(error);
    }

    return stateForView(saveState({
      status: "current",
      checkedAt: Date.now(),
      localVersion: version,
      latestVersion: version,
      installedSha: sha,
      latestSha: sha,
      availableSha: null,
      availableVersion: null,
      snoozedVersion: null,
      snoozedUntil: 0,
      retryAt: 0,
      installStartedAt: 0,
      error: null,
      errorKind: null,
    }));
  } catch (error) {
    const current = readState();
    if (current.errorKind !== "install" || !current.error) {
      failTokscaleUpdate("install", error);
    }
    throw error;
  }
}
