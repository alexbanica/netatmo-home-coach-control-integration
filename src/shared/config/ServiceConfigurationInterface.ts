export interface ServiceDeviceMapping {
  readonly sourceDeviceName: string;
  readonly sourceRoomName?: never;
  readonly targetHomeName: string;
  readonly targetRoomName: string;
}
export interface ServiceRoomMapping {
  readonly sourceRoomName: string;
  readonly sourceDeviceName?: never;
  readonly targetHomeName: string;
  readonly targetRoomName: string;
}
export type ServiceMapping = ServiceDeviceMapping | ServiceRoomMapping;
export interface ServiceCredentials {
  readonly accessToken: string;
  readonly refreshToken?: string;
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly username: string;
  readonly password: string;
}
export interface ServiceConfigurationInterface {
  readonly configFile: string;
  readonly syncIntervalMinutes: number;
  readonly maxReadingAgeMinutes: number;
  readonly dryRun: boolean;
  readonly maxCorrectionC: number;
  readonly retryUnchangedCycles: number;
  readonly calibrationStateFile: string;
  readonly healthcheckPort: number;
  readonly healthcheckMaxCycleMs: number;
  readonly credentials: ServiceCredentials;
  readonly mappings: readonly ServiceMapping[];
}
