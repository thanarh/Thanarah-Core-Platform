export const AppointmentReceptionStatus = {
  WAITING: 'WAITING',
  CALLED: 'CALLED',
  IN_ROOM: 'IN_ROOM',
  COMPLETED: 'COMPLETED',
  LEFT: 'LEFT',
} as const;

export type AppointmentReceptionStatus =
  (typeof AppointmentReceptionStatus)[keyof typeof AppointmentReceptionStatus];

export interface AppointmentReception {
  status: AppointmentReceptionStatus;
  checkedInAt: Date;
  checkedInBy: string;
  resourceId: string | null;
  updatedAt: Date;
  updatedBy: string;
}

export const ClinicOperationalResourceType = {
  ROOM: 'ROOM',
  CHAIR: 'CHAIR',
  EQUIPMENT: 'EQUIPMENT',
} as const;

export type ClinicOperationalResourceType =
  (typeof ClinicOperationalResourceType)[keyof typeof ClinicOperationalResourceType];

export const ClinicOperationalResourceStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;

export type ClinicOperationalResourceStatus =
  (typeof ClinicOperationalResourceStatus)[keyof typeof ClinicOperationalResourceStatus];

export interface ClinicOperationalResource {
  id: string;
  facilityId: string;
  branchId: string | null;
  name: string;
  type: ClinicOperationalResourceType;
  status: ClinicOperationalResourceStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
}

export type ClinicOperationalResourceResponse = Omit<
  ClinicOperationalResource,
  'createdBy' | 'updatedBy'
>;

export interface OperationalResourceListFilter {
  facilityId: string;
  branchId?: string;
  accessScope: {
    unrestricted: boolean;
    facilityIds: readonly string[];
    branchIds: readonly string[];
  };
}

export interface ReceptionQueueFilter {
  facilityId: string;
  branchId?: string;
  from: Date;
  to: Date;
  limit: number;
  offset: number;
  accessScope: {
    unrestricted: boolean;
    facilityIds: readonly string[];
    branchIds: readonly string[];
  };
}
