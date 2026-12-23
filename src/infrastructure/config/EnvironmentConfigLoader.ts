import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { TextDecoder } from "node:util";
import type { ServiceConfigurationInterface, ServiceCredentials, ServiceMapping } from "../../shared/config/ServiceConfigurationInterface.js";

const DEFAULT_SYNC_INTERVAL_MINUTES = 5;
const DEFAULT_MAX_READING_AGE_MINUTES = 15;
const DEFAULT_HEALTHCHECK_PORT = 8080;
const DEFAULT_HEALTHCHECK_MAX_CYCLE_SECONDS = 600;
const DEFAULT_MAX_CORRECTION_C = 5;
const DEFAULT_CALIBRATION_RETRY_UNCHANGED_CYCLES = 2;
const SECRET_PATHS = Object.freeze({
  ACCESS_TOKEN: "/run/secrets/ACCESS_TOKEN",
  REFRESH_TOKEN: "/run/secrets/REFRESH_TOKEN",
  CLIENT_SECRET: "/run/secrets/CLIENT_SECRET",
  NETATMO_PASSWORD: "/run/secrets/NETATMO_PASSWORD"
} as const);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInteger(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error(`${name} must be a positive integer`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${name} must be a safe positive integer`);
  return number;
}

function positiveCelsius(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!/^(?:[0-9]+(?:\.[0-9]0*)?|\.[0-9]0*)$/.test(value)) {
    throw new Error(`${name} must be a positive Celsius value in 0.1 degree increments`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || Math.round(number * 10) / 10 !== number) {
    throw new Error(`${name} must be a positive Celsius value in 0.1 degree increments`);
  }
  return number;
}

function required(value: string | undefined, key: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

async function credentialValue(env: NodeJS.ProcessEnv, key: keyof typeof SECRET_PATHS): Promise<string | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(SECRET_PATHS[key]);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return env[key];
    }
    throw new Error(`Unable to read secret file for ${key}: unreadable`);
  }

  let value: string;
  try {
    value = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`Invalid secret file for ${key}: invalid_utf8`);
  }
  if (value.endsWith("\r\n")) value = value.slice(0, -2);
  else if (value.endsWith("\n")) value = value.slice(0, -1);
  if (value.trim() === "" || /[\0\r\n]/.test(value)) {
    throw new Error(`Invalid secret file for ${key}: invalid_content`);
  }
  return value;
}

function parseMappings(document: unknown): readonly ServiceMapping[] {
  if (!isRecord(document)) throw new Error("Configuration must be a JSON object");
  if (Object.keys(document).some((key) => key !== "mappings")) throw new Error("Configuration contains unknown keys");
  const entries = document.mappings;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("Configuration mappings must be a nonempty array");
  }
  const targets = new Set<string>();
  const mappings = entries.map((mapping, index): ServiceMapping => {
    if (!isRecord(mapping)) throw new Error(`Mapping ${index + 1} must be an object`);
    const expected = ["sourceDeviceName", "sourceRoomName", "targetHomeName", "targetRoomName"] as const;
    const keys = Object.keys(mapping);
    const hasDeviceSource = Object.hasOwn(mapping, "sourceDeviceName");
    const hasRoomSource = Object.hasOwn(mapping, "sourceRoomName");
    if (keys.some((key) => !expected.includes(key as typeof expected[number])) ||
      hasDeviceSource === hasRoomSource || !Object.hasOwn(mapping, "targetHomeName") ||
      !Object.hasOwn(mapping, "targetRoomName") || keys.length !== 3) {
      throw new Error(`Mapping ${index + 1} must contain exactly one sourceDeviceName or sourceRoomName, targetHomeName and targetRoomName`);
    }
    const targetHomeName = mapping.targetHomeName;
    const targetRoomName = mapping.targetRoomName;
    const sourceName = hasDeviceSource ? mapping.sourceDeviceName : mapping.sourceRoomName;
    if (typeof targetHomeName !== "string" || targetHomeName.trim() === "") {
      throw new Error(`Mapping ${index + 1} requires a nonempty targetHomeName`);
    }
    if (typeof targetRoomName !== "string" || targetRoomName.trim() === "") {
      throw new Error(`Mapping ${index + 1} requires a nonempty targetRoomName`);
    }
    if (typeof sourceName !== "string" || sourceName.trim() === "") {
      throw new Error(`Mapping ${index + 1} requires a nonempty ${hasDeviceSource ? "sourceDeviceName" : "sourceRoomName"}`);
    }
    if (hasRoomSource && sourceName === targetRoomName) {
      throw new Error(`Mapping ${index + 1} cannot use its target room as its source room`);
    }
    const target = JSON.stringify([targetHomeName, targetRoomName]);
    if (targets.has(target)) throw new Error(`Duplicate target in mapping ${index + 1}`);
    targets.add(target);
    if (hasDeviceSource) return Object.freeze({ sourceDeviceName: sourceName, targetHomeName, targetRoomName });
    return Object.freeze({ sourceRoomName: sourceName, targetHomeName, targetRoomName });
  });
  return Object.freeze(mappings);
}

export interface EnvironmentConfigLoadOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
}

/** Load and validate all configuration before callers perform any network work.
 * Returns secrets separately from public runtime settings; never logs this object.
 */
export async function loadConfig({ env = process.env, cwd = process.cwd() }: EnvironmentConfigLoadOptions = {}): Promise<ServiceConfigurationInterface> {
  const configPath = resolve(cwd, env.CONFIG_FILE || "./config.json");
  let raw: string;
  try {
    raw = await readFile(configPath, "utf8");
  } catch {
    throw new Error(`Unable to read configuration file: ${configPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`Configuration file is not valid JSON: ${configPath}`);
  }
  const mappings = parseMappings(parsed);

  const syncIntervalMinutes = positiveInteger(env.SYNC_INTERVAL_MINUTES, "SYNC_INTERVAL_MINUTES", DEFAULT_SYNC_INTERVAL_MINUTES);
  const maxReadingAgeMinutes = positiveInteger(env.MAX_READING_AGE_MINUTES, "MAX_READING_AGE_MINUTES", DEFAULT_MAX_READING_AGE_MINUTES);
  const healthcheckPort = positiveInteger(env.HEALTHCHECK_PORT, "HEALTHCHECK_PORT", DEFAULT_HEALTHCHECK_PORT);
  if (healthcheckPort > 65535) throw new Error("HEALTHCHECK_PORT must be between 1 and 65535");
  const healthcheckMaxCycleSeconds = positiveInteger(env.HEALTHCHECK_MAX_CYCLE_SECONDS, "HEALTHCHECK_MAX_CYCLE_SECONDS", DEFAULT_HEALTHCHECK_MAX_CYCLE_SECONDS);
  const healthcheckMaxCycleMs = healthcheckMaxCycleSeconds * 1000;
  if (!Number.isSafeInteger(healthcheckMaxCycleMs)) throw new Error("HEALTHCHECK_MAX_CYCLE_SECONDS must convert to safe milliseconds");
  const dryRunValue = env.DRY_RUN ?? "false";
  if (dryRunValue !== "true" && dryRunValue !== "false") throw new Error("DRY_RUN must be exactly true or false");
  const maxCorrectionC = positiveCelsius(env.MAX_CORRECTION_C, "MAX_CORRECTION_C", DEFAULT_MAX_CORRECTION_C);
  const retryUnchangedCycles = positiveInteger(env.CALIBRATION_RETRY_UNCHANGED_CYCLES, "CALIBRATION_RETRY_UNCHANGED_CYCLES", DEFAULT_CALIBRATION_RETRY_UNCHANGED_CYCLES);
  const calibrationStateFile = resolve(cwd, env.CALIBRATION_STATE_FILE || "./calibration-state.json");

  const [accessToken, refreshToken, clientSecret, password] = await Promise.all([
    credentialValue(env, "ACCESS_TOKEN"),
    credentialValue(env, "REFRESH_TOKEN"),
    credentialValue(env, "CLIENT_SECRET"),
    credentialValue(env, "NETATMO_PASSWORD")
  ]);
  const refreshValues = { REFRESH_TOKEN: refreshToken, CLIENT_ID: env.CLIENT_ID, CLIENT_SECRET: clientSecret };
  const refreshKeys = ["REFRESH_TOKEN", "CLIENT_ID", "CLIENT_SECRET"] as const;
  const suppliedRefreshKeys = refreshKeys.filter((key) => typeof refreshValues[key] === "string" && refreshValues[key]?.trim() !== "");
  if (suppliedRefreshKeys.length !== 0 && suppliedRefreshKeys.length !== refreshKeys.length) {
    throw new Error("REFRESH_TOKEN, CLIENT_ID and CLIENT_SECRET must be supplied together");
  }

  const credentials: ServiceCredentials = Object.freeze({
    accessToken: required(accessToken, "ACCESS_TOKEN"),
    refreshToken: suppliedRefreshKeys.length ? refreshToken : undefined,
    clientId: suppliedRefreshKeys.length ? env.CLIENT_ID : undefined,
    clientSecret: suppliedRefreshKeys.length ? clientSecret : undefined,
    username: required(env.NETATMO_USERNAME, "NETATMO_USERNAME"),
    password: required(password, "NETATMO_PASSWORD")
  });

  return Object.freeze({
    configFile: configPath,
    syncIntervalMinutes,
    maxReadingAgeMinutes,
    dryRun: dryRunValue === "true",
    maxCorrectionC,
    retryUnchangedCycles,
    calibrationStateFile,
    healthcheckPort,
    healthcheckMaxCycleMs,
    credentials,
    mappings
  });
}

export class EnvironmentConfigLoader {
  load(options: EnvironmentConfigLoadOptions = {}): Promise<ServiceConfigurationInterface> {
    return loadConfig(options);
  }
}
