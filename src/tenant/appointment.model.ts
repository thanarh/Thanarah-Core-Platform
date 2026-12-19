import type { AppointmentReception } from './clinic-reception.model';

export const AppointmentStatus = {
  SCHEDULED: 'SCHEDULED',
  CANCELLED: 'CANCELLED',
} as const;

export type AppointmentStatus = (typeof AppointmentStatus)[keyof typeof AppointmentStatus];

export interface AppointmentRecord {
  id: string;
  patientId: string;
  doctorId: string;
  facilityId: string;
  branchId: string | null;
  serviceId: string | null;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  reason: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  /** Internal optimistic-concurrency version; it is not returned by the API. */
  version: number;
  /** Reception is separate from the clinical encounter and absent on older records. */
  reception?: AppointmentReception | null;
}

export interface AppointmentBusyInterval {
  doctorId: string;
  startsAt: Date;
  endsAt: Date;
}

export type AppointmentResponse = Omit<
  AppointmentRecord,
  'createdBy' | 'updatedBy' | 'cancelledBy' | 'version' | 'reception'
> & {
  reception: Pick<AppointmentReception, 'status' | 'checkedInAt' | 'resourceId' | 'updatedAt'> | null;
};

export interface AppointmentAccessScope {
  unrestricted: boolean;
  facilityIds: readonly string[];
  branchIds: readonly string[];
}

export interface AppointmentListFilter {
  from?: Date;
  to?: Date;
  search?: string;
  searchPatientRecords?: boolean;
  doctorId?: string;
  facilityId?: string;
  branchId?: string;
  patientId?: string;
  serviceId?: string;
  status?: AppointmentStatus;
  limit: number;
  offset: number;
  accessScope: AppointmentAccessScope;
}

export interface AppointmentListResult {
  items: AppointmentRecord[];
  limit: number;
  offset: number;
  total: number;
  hasNext: boolean;
}
