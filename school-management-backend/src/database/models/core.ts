import { c, defineModel } from '../define.ts';

const none = { tenancy: 'none' } as const;
const required = { tenancy: 'required' } as const;
const optional = { tenancy: 'optional' } as const;

export const School = defineModel('School', 'schools', {
  name: c.str(200), code: c.str(20), email: c.str(190), phone: c.str(30),
  addressLine: c.opt(c.str(255)), city: c.opt(c.str(100)), state: c.opt(c.str(100)), postalCode: c.opt(c.str(20)),
  country: c.def(c.str(100), 'India'), board: c.opt(c.str(60)), website: c.opt(c.str(255)),
  logoFileId: c.opt(c.ref()), brandColor: c.def(c.str(7), '#172554'),
  timezone: c.def(c.str(60), 'Asia/Kolkata'), currency: c.def(c.str(3), 'INR'), locale: c.def(c.str(10), 'en-IN'),
  status: c.oneOf(['active', 'suspended'], 'active'), onboardingCompletedAt: c.opt(c.at()),
}, none);

export const SchoolRegistration = defineModel('SchoolRegistration', 'school_registrations', {
  schoolName: c.str(200), schoolEmail: c.str(190), schoolPhone: c.str(30),
  addressLine: c.opt(c.str(255)), city: c.opt(c.str(100)), state: c.opt(c.str(100)), postalCode: c.opt(c.str(20)),
  country: c.def(c.str(100), 'India'), board: c.opt(c.str(60)), expectedStudents: c.opt(c.int()),
  adminName: c.str(150), adminEmail: c.str(190), adminPhone: c.str(30),
  status: c.oneOf(['pending', 'approved', 'rejected'], 'pending'), reviewNote: c.opt(c.str(500)),
  reviewedBy: c.opt(c.ref()), reviewedAt: c.opt(c.at()), approvedSchoolId: c.opt(c.ref()),
}, none);

export const SubscriptionPlan = defineModel('SubscriptionPlan', 'subscription_plans', {
  name: c.str(100), code: c.str(40), description: c.opt(c.str(500)), price: c.dec(),
  billingCycle: c.oneOf(['monthly', 'yearly'], 'yearly'), maxStudents: c.opt(c.int()), maxStaff: c.opt(c.int()),
  trialDays: c.def(c.int(), 0), isActive: c.bool(true),
}, none);

export const SchoolSubscription = defineModel('SchoolSubscription', 'school_subscriptions', {
  planId: c.ref(), status: c.oneOf(['trial', 'active', 'expired', 'cancelled'], 'trial'),
  price: c.dec(), startsOn: c.date(), endsOn: c.date(),
}, required);

export const PlatformSetting = defineModel('PlatformSetting', 'platform_settings', {
  key: c.str(100), value: c.json<unknown>(),
}, none);

export const User = defineModel('User', 'users', {
  email: c.str(190), passwordHash: c.opt(c.str(255)), name: c.str(150), phone: c.opt(c.str(30)),
  userType: c.oneOf(['platform', 'staff', 'parent', 'student']),
  status: c.oneOf(['invited', 'active', 'inactive'], 'invited'), avatarFileId: c.opt(c.ref()),
  lastLoginAt: c.opt(c.at()), passwordChangedAt: c.opt(c.at()),
}, optional);

export const Role = defineModel('Role', 'roles', {
  code: c.str(60), name: c.str(100), description: c.opt(c.str(255)), isSystem: c.bool(), isActive: c.bool(true),
}, optional);

export const Permission = defineModel('Permission', 'permissions', {
  code: c.str(80), module: c.str(60), description: c.str(255), scope: c.oneOf(['platform', 'school']),
}, none);

export const RolePermission = defineModel('RolePermission', 'role_permissions', { roleId: c.ref(), permissionId: c.ref() }, none);
export const UserRole = defineModel('UserRole', 'user_roles', { userId: c.ref(), roleId: c.ref() }, none);

export const RefreshToken = defineModel('RefreshToken', 'refresh_tokens', {
  userId: c.ref(), familyId: c.ref(), tokenHash: c.str(64), expiresAt: c.at(), rotatedAt: c.opt(c.at()),
  revokedAt: c.opt(c.at()), ip: c.opt(c.str(45)), userAgent: c.opt(c.str(255)),
}, none);

export const UserToken = defineModel('UserToken', 'user_tokens', {
  userId: c.ref(), purpose: c.oneOf(['activation', 'password_reset']), tokenHash: c.str(64), expiresAt: c.at(), usedAt: c.opt(c.at()),
}, none);

export const LoginAttempt = defineModel('LoginAttempt', 'login_attempts', {
  email: c.str(190), ip: c.str(45), succeeded: c.bool(),
}, { tenancy: 'none', updatedAt: false });

export const AuditLog = defineModel('AuditLog', 'audit_logs', {
  userId: c.opt(c.ref()), userName: c.opt(c.str(150)), action: c.str(80), entityType: c.str(60), entityId: c.opt(c.str(36)),
  summary: c.opt(c.str(500)), before: c.opt(c.json<Record<string, unknown>>()), after: c.opt(c.json<Record<string, unknown>>()),
  ip: c.opt(c.str(45)), requestId: c.opt(c.str(64)),
}, { tenancy: 'optional', updatedAt: false });

export const StoredFile = defineModel('StoredFile', 'files', {
  storageKey: c.str(255), originalName: c.str(255), mimeType: c.str(100), size: c.int(),
  category: c.oneOf(['logo', 'photo', 'student_document', 'employee_document', 'homework', 'submission', 'report_card', 'receipt', 'announcement']),
  uploadedBy: c.opt(c.ref()),
}, { tenancy: 'required', paranoid: true });

export const GridView = defineModel('GridView', 'grid_views', {
  userId: c.ref(), module: c.str(60), name: c.str(100), isDefault: c.bool(), state: c.json<Record<string, unknown>>(),
}, none);

export const Sequence = defineModel('Sequence', 'sequences', { name: c.str(60), value: c.def(c.int(), 0) }, required);

export const IdempotencyKey = defineModel('IdempotencyKey', 'idempotency_keys', {
  scope: c.str(60), key: c.str(100), requestHash: c.str(64), response: c.opt(c.json<unknown>()),
}, required);

User.belongsToMany(Role, { through: UserRole, as: 'roles', foreignKey: 'userId', otherKey: 'roleId' });
Role.belongsToMany(User, { through: UserRole, as: 'users', foreignKey: 'roleId', otherKey: 'userId' });
User.hasMany(UserRole, { as: 'userRoles', foreignKey: 'userId' });
Role.belongsToMany(Permission, { through: RolePermission, as: 'permissions', foreignKey: 'roleId', otherKey: 'permissionId' });
User.belongsTo(School, { as: 'school', foreignKey: 'schoolId' });
SchoolSubscription.belongsTo(SubscriptionPlan, { as: 'plan', foreignKey: 'planId' });
SchoolSubscription.belongsTo(School, { as: 'school', foreignKey: 'schoolId' });
School.hasMany(SchoolSubscription, { as: 'subscriptions', foreignKey: 'schoolId' });
