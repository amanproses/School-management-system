import type { Permission } from './rbac/catalogue.ts';

export type UserType = 'platform' | 'staff' | 'parent' | 'student';

export class AuthContext {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly userType: UserType;
  readonly schoolId: string | null;
  readonly sessionId: string;
  readonly permissions: ReadonlySet<string>;
  constructor(init: Omit<AuthContext, 'can' | 'canAny' | 'holdsAll'>) {
    this.userId = init.userId;
    this.name = init.name;
    this.email = init.email;
    this.userType = init.userType;
    this.schoolId = init.schoolId;
    this.sessionId = init.sessionId;
    this.permissions = init.permissions;
  }
  can(permission: Permission) {
    return this.permissions.has(permission);
  }
  canAny(permissions: readonly Permission[]) {
    return permissions.some((p) => this.permissions.has(p));
  }
  holdsAll(codes: Iterable<string>) {
    return [...codes].every((code) => this.permissions.has(code));
  }
}
