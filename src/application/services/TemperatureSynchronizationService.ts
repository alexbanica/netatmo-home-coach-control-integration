import type { CalibrationMapping } from "../../domain/models/CalibrationMapping.js";
import type { CycleOutcome } from "../../domain/models/CalibrationTypes.js";
import { CalibrationPolicy } from "../../domain/services/CalibrationPolicy.js";
import { MappingResolver } from "../../domain/services/MappingResolver.js";
import type { SynchronizationGatewayInterface } from "../ports/SynchronizationGatewayInterface.js";
import type { TemperatureSynchronizationServiceInterface, SynchronizationCycleResult, SynchronizationExecutionOptions } from "./interfaces/TemperatureSynchronizationServiceInterface.js";
import type { LoggerInterface } from "../../shared/logging/interfaces/LoggerInterface.js";
import type { ClockInterface } from "../../shared/clock/interfaces/ClockInterface.js";
import type { CalibrationStateRecord, CalibrationStateStoreInterface } from "../ports/CalibrationStateStoreInterface.js";

export interface SynchronizationConfigurationSubset {
  readonly mappings: readonly CalibrationMapping[];
  readonly maxReadingAgeMinutes: number;
  readonly dryRun: boolean;
  readonly maxCorrectionC?: number;
  readonly retryUnchangedCycles?: number;
  readonly calibrationStateRecords?: readonly CalibrationStateRecord[];
}

interface PendingRoomGuard {
  readonly preWriteTemperature: number;
  unchangedCycles: number;
  readonly timedOut: boolean;
  lastCountedCycle: number;
}

const cycleLocks = new WeakMap<object, Promise<void>>();
function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function failCode(error: unknown): string {
  const value = record(error);
  if (value?.status === 429) return "ERR_RATE_LIMIT";
  if (typeof value?.status === "number" && Number.isInteger(value.status) && value.status >= 100 && value.status <= 599) return `HTTP_${value.status}`;
  if (typeof value?.code === "number" && Number.isInteger(value.code)) return `API_${value.code}`;
  const code = value?.code;
  return typeof code === "string" && ["ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "ENOTFOUND", "ERR_NETWORK", "ERR_INVALID_SESSION"].includes(code) ? code : "ERR_NETWORK";
}
function aborted(error: unknown, signal?: AbortSignal): boolean {
  const value = record(error);
  return signal?.aborted === true || value?.name === "AbortError" || value?.code === "ABORT_ERR";
}
function retryDelay(error: unknown): number {
  const delay = record(error)?.retryAfterMs;
  return typeof delay === "number" && Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : 0;
}
function result(mapping: CalibrationMapping, outcome: CycleOutcome["outcome"], reason?: string, extra: Partial<CycleOutcome> = {}): CycleOutcome {
  return { ...(mapping.sourceRoomName === undefined ? { sourceDeviceName: mapping.sourceDeviceName } : { sourceRoomName: mapping.sourceRoomName }), targetHomeName: mapping.targetHomeName, targetRoomName: mapping.targetRoomName, outcome, ...(reason ? { reason } : {}), ...extra };
}

/** Executes one deterministic, sequential synchronization cycle through injected ports. */
export class TemperatureSynchronizationService implements TemperatureSynchronizationServiceInterface {
  private readonly resolver = new MappingResolver();
  private readonly policy = new CalibrationPolicy();
  private readonly roomGuards = new Map<string, PendingRoomGuard>();
  private readonly persistedRecords = new Map<string, CalibrationStateRecord>();
  private cycleSequence = 0;
  private stateSavePending = false;

  constructor(
    private readonly configuration: SynchronizationConfigurationSubset,
    private readonly gateway: SynchronizationGatewayInterface,
    private readonly logger: LoggerInterface,
    private readonly clock: ClockInterface,
    private readonly calibrationStateStore?: CalibrationStateStoreInterface
  ) {
    for (const record of configuration.calibrationStateRecords ?? []) {
      const key = this.roomKey(record.homeId, record.roomId);
      this.persistedRecords.set(key, record);
      this.roomGuards.set(key, { preWriteTemperature: record.preWriteTemperature, unchangedCycles: 0, timedOut: false, lastCountedCycle: 0 });
    }
  }

  private roomKey(homeId: string, roomId: string): string { return JSON.stringify([homeId, roomId]); }

  private async saveState(): Promise<void> {
    if (!this.calibrationStateStore) return;
    await this.calibrationStateStore.save([...this.persistedRecords.values()]);
    this.stateSavePending = false;
  }

  async execute(options: SynchronizationExecutionOptions = {}): Promise<SynchronizationCycleResult> {
    const prior = cycleLocks.get(this.gateway) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const queued = prior.then(() => current);
    cycleLocks.set(this.gateway, queued);
    await prior;
    try { return await this.executeLocked(options); }
    finally { release(); if (cycleLocks.get(this.gateway) === queued) cycleLocks.delete(this.gateway); }
  }

  private emit(mapping: CalibrationMapping, outcome: CycleOutcome, cycleId: number | string): void {
    try {
      const sourceName = outcome.sourceRoomName ?? outcome.sourceDeviceName;
      this.logger.log({
        event: outcome.reason ? `sync.mapping.${outcome.reason}` : "sync.mapping.updated",
        cycleId,
        mapping: `${sourceName} -> ${mapping.targetHomeName}/${mapping.targetRoomName}`,
        outcome: outcome.outcome,
        sourceDeviceName: outcome.sourceDeviceName,
        sourceRoomName: outcome.sourceRoomName,
        targetHomeName: mapping.targetHomeName,
        targetRoomName: mapping.targetRoomName,
        sourceTemperature: outcome.sourceTemperature,
        currentTemperature: outcome.currentTemperature,
        correctedTemperature: outcome.correctedTemperature,
        ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {})
      });
    } catch { /* Logging must not interrupt synchronization. */ }
  }

  private async executeLocked(options: SynchronizationExecutionOptions): Promise<SynchronizationCycleResult> {
    this.cycleSequence += 1;
    const cycleSequence = this.cycleSequence;
    const { signal, cycleId = 1 } = options;
    const outcomes: CycleOutcome[] = [];
    let retryAfterMs = 0;
    const mappings = this.configuration.mappings;
    const add = (mapping: CalibrationMapping, entry: CycleOutcome): void => { outcomes.push(entry); this.emit(mapping, entry, cycleId); };
    const completeRemaining = (from: number, outcome: CycleOutcome["outcome"], reason: string, errorCode?: string): void => {
      for (let index = from; index < mappings.length; index += 1) add(mappings[index]!, result(mappings[index]!, outcome, reason, errorCode ? { errorCode } : {}));
    };
    const halt = (error: unknown, index: number): boolean => {
      const err = record(error);
      if (err?.status === 429) { retryAfterMs = retryDelay(error); completeRemaining(index, "skipped", "rate_limited", "ERR_RATE_LIMIT"); return true; }
      if (aborted(error, signal)) { completeRemaining(index, "skipped", "aborted"); return true; }
      return false;
    };
    if (this.stateSavePending) {
      try { await this.saveState(); }
      catch {
        completeRemaining(0, "skipped", "calibration_state_save_failed");
        return { outcomes, retryAfterMs };
      }
    }
    if (signal?.aborted) { completeRemaining(0, "skipped", "aborted"); return { outcomes, retryAfterMs }; }
    try {
      this.gateway.beginCycle?.();
      let coachData: unknown;
      let coachError: unknown;
      let coachFailed = false;
      let homesData: unknown;
      const needsCoach = mappings.some((mapping) => mapping.sourceRoomName === undefined);
      const hasRoomMappings = mappings.some((mapping) => mapping.sourceRoomName !== undefined);
      if (needsCoach) {
        try { coachData = await this.gateway.getHomeCoachData({ signal }); }
        catch (error) {
          if (halt(error, 0)) return { outcomes, retryAfterMs };
          coachError = error;
          coachFailed = true;
        }
        if (signal?.aborted) { completeRemaining(0, "skipped", "aborted"); return { outcomes, retryAfterMs }; }
        if (coachFailed && !hasRoomMappings) {
          completeRemaining(0, "failed", "discovery_failed", failCode(coachError));
          return { outcomes, retryAfterMs };
        }
      }
      try { homesData = await this.gateway.getHomesData({ signal }); }
      catch (error) {
        if (halt(error, 0)) return { outcomes, retryAfterMs };
        completeRemaining(0, "failed", "discovery_failed", failCode(error));
        return { outcomes, retryAfterMs };
      }
      for (let index = 0; index < mappings.length; index += 1) {
        const mapping = mappings[index]!;
        if (signal?.aborted) { completeRemaining(index, "skipped", "aborted"); break; }
        let sourceTemperatureValue: number;
        let sourceTimestamp: number;
        let sourceRoomId: string | undefined;
        let resolvedTarget: ReturnType<MappingResolver["resolveTarget"]> | undefined;
        if (mapping.sourceRoomName !== undefined) {
          const sourceRoom = this.resolver.resolveRoomSource(homesData, mapping);
          if ("reason" in sourceRoom) { add(mapping, result(mapping, "skipped", sourceRoom.reason)); continue; }
          const roomTarget = this.resolver.resolveTarget(homesData, mapping);
          if ("reason" in roomTarget) { add(mapping, result(mapping, "skipped", roomTarget.reason)); continue; }
          resolvedTarget = roomTarget;
          sourceRoomId = sourceRoom.roomId;
          let reading: unknown;
          try { reading = await this.gateway.getRoomTemperature(roomTarget.homeId, sourceRoom.roomId, { signal }); }
          catch (error) {
            if (halt(error, index)) break;
            add(mapping, result(mapping, "failed", "source_read_failed", { errorCode: failCode(error) })); continue;
          }
          if (signal?.aborted) { completeRemaining(index, "skipped", "aborted"); break; }
          const sample = record(reading);
          if (!sample || typeof sample.temperatureCelsius !== "number" || !Number.isFinite(sample.temperatureCelsius)) {
            add(mapping, result(mapping, "skipped", "source_temperature_invalid")); continue;
          }
          if (typeof sample.timestamp !== "number" || !Number.isFinite(sample.timestamp)) {
            add(mapping, result(mapping, "skipped", "source_timestamp_invalid", { sourceTemperature: this.policy.roundCelsius(sample.temperatureCelsius) })); continue;
          }
          sourceTemperatureValue = sample.temperatureCelsius;
          sourceTimestamp = sample.timestamp;
        } else {
          if (coachFailed) { add(mapping, result(mapping, "failed", "discovery_failed", { errorCode: failCode(coachError) })); continue; }
          const source = this.resolver.resolveSource(coachData, mapping);
          if ("reason" in source) {
            add(mapping, result(mapping, "skipped", source.reason, source.sourceTemperature === undefined ? {} : { sourceTemperature: this.policy.roundCelsius(source.sourceTemperature) }));
            continue;
          }
          sourceTemperatureValue = source.sourceTemperature;
          sourceTimestamp = source.timestamp;
        }
        const sourceTemperature = this.policy.roundCelsius(sourceTemperatureValue);
        const staleReason = this.policy.sourceAgeReason(sourceTimestamp, this.configuration.maxReadingAgeMinutes, this.clock.now());
        if (staleReason) { add(mapping, result(mapping, "skipped", staleReason, { sourceTemperature })); continue; }
        const target = resolvedTarget ?? this.resolver.resolveTarget(homesData, mapping);
        if ("reason" in target) { add(mapping, result(mapping, "skipped", target.reason, { sourceTemperature })); continue; }
        if (sourceRoomId && sourceRoomId === target.roomId) { add(mapping, result(mapping, "skipped", "source_room_matches_target", { sourceTemperature })); continue; }
        let status: unknown;
        try { status = await this.gateway.getHomeStatus(target.homeId, { signal }); }
        catch (error) {
          if (halt(error, index)) break;
          const err = record(error);
          const outcome = err?.outcome === "indeterminate" || err?.outcome === "failed" ? err.outcome : "failed";
          add(mapping, result(mapping, outcome, "target_status_failed", { sourceTemperature, errorCode: failCode(error) })); continue;
        }
        if (signal?.aborted) { completeRemaining(index, "skipped", "aborted"); break; }
        const rooms = record(record(record(status)?.body)?.home)?.rooms;
        const statusRooms = Array.isArray(rooms) ? rooms : [];
        const matches = statusRooms.filter((item) => record(item)?.id === target.roomId);
        const targetRoom = matches.length === 1 ? record(matches[0]) : undefined;
        if (sourceRoomId) {
          const sourceMatches = statusRooms.filter((item) => record(item)?.id === sourceRoomId);
          if (sourceMatches.some((item) => record(item)?.reachable === false)) {
            add(mapping, result(mapping, "skipped", "source_room_unreachable", { sourceTemperature })); continue;
          }
          if (sourceMatches.length > 1) {
            add(mapping, result(mapping, "skipped", "source_room_ambiguous", { sourceTemperature })); continue;
          }
        }
        if (!targetRoom || targetRoom.reachable === false) {
          add(mapping, result(mapping, "skipped", targetRoom ? "target_unreachable" : "target_status_missing", { sourceTemperature })); continue;
        }
        const measured = targetRoom.therm_measured_temperature;
        if (typeof measured !== "number" || !Number.isFinite(measured)) { add(mapping, result(mapping, "skipped", "target_temperature_invalid", { sourceTemperature })); continue; }
        const roomKey = this.roomKey(target.homeId, target.roomId);
        let guard = this.roomGuards.get(roomKey);
        let timedOutThisCycle = false;
        if (guard) {
          const normalizedMeasured = this.policy.roundCelsius(measured);
          const readingChanged = normalizedMeasured !== guard.preWriteTemperature;
          if (guard.timedOut && guard.lastCountedCycle === cycleSequence) {
            timedOutThisCycle = true;
          } else if (readingChanged || guard.timedOut) {
            this.roomGuards.delete(roomKey);
            guard = undefined;
          } else {
            if (guard.lastCountedCycle !== cycleSequence) {
              if (guard.unchangedCycles < (this.configuration.retryUnchangedCycles ?? 2)) guard.unchangedCycles += 1;
              guard.lastCountedCycle = cycleSequence;
            }
          }
        }
        const latestReason = this.policy.sourceAgeReason(sourceTimestamp, this.configuration.maxReadingAgeMinutes, this.clock.now());
        const decision = this.policy.decide(sourceTemperatureValue, measured, this.configuration.dryRun, this.configuration.maxCorrectionC ?? 5);
        const detail = { sourceTemperature, currentTemperature: decision.currentTemperature, correctedTemperature: decision.correctedTemperature };
        if (latestReason) { add(mapping, result(mapping, "skipped", latestReason, detail)); continue; }
        if (decision.outcome !== "write") { add(mapping, result(mapping, decision.outcome, decision.reason, detail)); continue; }
        if (this.stateSavePending) { add(mapping, result(mapping, "skipped", "calibration_state_save_failed", detail)); continue; }
        if (timedOutThisCycle) { add(mapping, result(mapping, "skipped", "awaiting_room_temperature_change", detail)); continue; }
        if (guard && !guard.timedOut && guard.unchangedCycles < (this.configuration.retryUnchangedCycles ?? 2)) {
          add(mapping, result(mapping, "skipped", "awaiting_room_temperature_change", detail)); continue;
        }
        if (signal?.aborted) { completeRemaining(index, "skipped", "aborted"); break; }
        try {
          const response = record(await this.gateway.calibrateRoom({
            homeId: target.homeId, roomId: target.roomId,
            currentTemperature: decision.currentTemperature!, correctedTemperature: decision.correctedTemperature!, signal,
            beforeWrite: () => this.policy.sourceAgeReason(sourceTimestamp, this.configuration.maxReadingAgeMinutes, this.clock.now())
          }));
          const outcome = response?.outcome;
          let entry: CycleOutcome;
          if (outcome === "updated") {
            this.roomGuards.set(roomKey, { preWriteTemperature: this.policy.roundCelsius(measured), unchangedCycles: 0, timedOut: false, lastCountedCycle: cycleSequence });
            const stateRecord: CalibrationStateRecord = { homeId: target.homeId, roomId: target.roomId, preWriteTemperature: this.policy.roundCelsius(measured) };
            this.persistedRecords.set(roomKey, stateRecord);
            try { await this.saveState(); entry = result(mapping, "updated", undefined, detail); }
            catch { this.stateSavePending = true; entry = result(mapping, "updated", "calibration_state_save_failed", detail); }
          }
          else if (outcome === "no-op") entry = result(mapping, "no-op", "nothing_to_modify", detail);
          else if (outcome === "failed" || outcome === "indeterminate") entry = result(mapping, outcome, "calibration_not_confirmed", detail);
          else entry = result(mapping, "indeterminate", "calibration_response_invalid", detail);
          if (response?.status === 429) { entry.outcome = "failed"; entry.reason = "rate_limited"; entry.errorCode = "ERR_RATE_LIMIT"; retryAfterMs = retryDelay(response); }
          add(mapping, entry);
          if (response?.status === 429) { completeRemaining(index + 1, "skipped", "rate_limited", "ERR_RATE_LIMIT"); break; }
        } catch (error) {
          if (record(error)?.code === "SOURCE_STALE") { add(mapping, result(mapping, "skipped", "source_stale", detail)); continue; }
          const err = record(error);
          if (err?.postTimeout === true) this.roomGuards.set(roomKey, { preWriteTemperature: this.policy.roundCelsius(measured), unchangedCycles: 0, timedOut: true, lastCountedCycle: cycleSequence });
          if (halt(error, index)) break;
          const outcome = err?.outcome === "indeterminate" || err?.outcome === "failed" ? err.outcome : "failed";
          add(mapping, result(mapping, outcome, "calibration_failed", { ...detail, errorCode: failCode(error) }));
        }
      }
      return { outcomes, retryAfterMs };
    } catch (error) {
      if (!aborted(error, signal)) throw error;
      completeRemaining(outcomes.length, "skipped", "aborted");
      return { outcomes, retryAfterMs };
    }
  }
}
