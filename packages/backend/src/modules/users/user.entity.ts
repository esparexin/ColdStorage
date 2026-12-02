import type { Role, UserStatus } from '@cold-storage/contracts';

export interface UserEntity {
  id: string;
  fullName: string;
  username: string;
  employeeId: string;
  mobile: string;
  email: string;
  role: Role;
  roleId?: string | null;
  facilityIds: string[];
  status: UserStatus;
  passwordHash: string;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  failedAttempts?: number;
  lockoutUntil?: Date | null;
  passwordChangedAt?: Date | null;
  tokenVersion?: number;
  createdAt: Date;
  updatedAt: Date;
}
