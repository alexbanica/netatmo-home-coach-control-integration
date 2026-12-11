export interface DeviceCalibrationMapping {
  readonly sourceDeviceName: string;
  readonly sourceRoomName?: never;
  readonly targetHomeName: string;
  readonly targetRoomName: string;
}

export interface RoomCalibrationMapping {
  readonly sourceRoomName: string;
  readonly sourceDeviceName?: never;
  readonly targetHomeName: string;
  readonly targetRoomName: string;
}

export type CalibrationMapping = DeviceCalibrationMapping | RoomCalibrationMapping;
