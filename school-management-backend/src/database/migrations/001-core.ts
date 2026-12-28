import { migration, table, tenantFk, tenantTable } from './helpers.ts';

export default migration('001-core', [
  table('schools', [
    'name VARCHAR(200) NOT NULL', 'code VARCHAR(20) NOT NULL', 'email VARCHAR(190) NOT NULL', 'phone VARCHAR(30) NOT NULL',
    'address_line VARCHAR(255)', 'city VARCHAR(100)', 'state VARCHAR(100)', 'postal_code VARCHAR(20)',
    "country VARCHAR(100) NOT NULL DEFAULT 'India'", 'board VARCHAR(60)', 'website VARCHAR(255)',
    'logo_file_id {id}', "brand_color VARCHAR(7) NOT NULL DEFAULT '#172554'", "timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata'",
    "currency VARCHAR(3) NOT NULL DEFAULT 'INR'", "locale VARCHAR(10) NOT NULL DEFAULT 'en-IN'",
    "status VARCHAR(30) NOT NULL DEFAULT 'active'", 'onboarding_completed_at DATETIME',
    'UNIQUE KEY uq_schools_code (code)', 'KEY ix_schools_status (status)',
  ]),
  table('users', [
    'school_id {id}', 'email VARCHAR(190) NOT NULL', 'password_hash VARCHAR(255)', 'name VARCHAR(150) NOT NULL', 'phone VARCHAR(30)',
    'user_type VARCHAR(30) NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'invited'", 'avatar_file_id {id}',
    'last_login_at DATETIME', 'password_changed_at DATETIME',
    'UNIQUE KEY uq_users_email (email)', 'UNIQUE KEY uq_users_tenant (school_id, id)', 'KEY ix_users_type (school_id, user_type, status)',
    'CONSTRAINT fk_users_school FOREIGN KEY (school_id) REFERENCES schools (id)',
    "CONSTRAINT ck_users_school CHECK ((user_type = 'platform') = (school_id IS NULL))",
  ]),
  table('school_registrations', [
    'school_name VARCHAR(200) NOT NULL', 'school_email VARCHAR(190) NOT NULL', 'school_phone VARCHAR(30) NOT NULL',
    'address_line VARCHAR(255)', 'city VARCHAR(100)', 'state VARCHAR(100)', 'postal_code VARCHAR(20)',
    "country VARCHAR(100) NOT NULL DEFAULT 'India'", 'board VARCHAR(60)', 'expected_students INT',
    'admin_name VARCHAR(150) NOT NULL', 'admin_email VARCHAR(190) NOT NULL', 'admin_phone VARCHAR(30) NOT NULL',
    "status VARCHAR(30) NOT NULL DEFAULT 'pending'", 'review_note VARCHAR(500)', 'reviewed_by {id}', 'reviewed_at DATETIME', 'approved_school_id {id}',
    'KEY ix_registrations_status (status, created_at)', 'KEY ix_registrations_email (admin_email)',
    'CONSTRAINT fk_registrations_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id)',
    'CONSTRAINT fk_registrations_school FOREIGN KEY (approved_school_id) REFERENCES schools (id)',
  ]),
  table('subscription_plans', [
    'name VARCHAR(100) NOT NULL', 'code VARCHAR(40) NOT NULL', 'description VARCHAR(500)', 'price DECIMAL(12,2) NOT NULL',
    "billing_cycle VARCHAR(30) NOT NULL DEFAULT 'yearly'", 'max_students INT', 'max_staff INT', 'trial_days INT NOT NULL DEFAULT 0',
    'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_plans_code (code)', 'CONSTRAINT ck_plans_price CHECK (price >= 0)',
  ]),
  tenantTable('school_subscriptions', [
    'plan_id {id} NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'trial'", 'price DECIMAL(12,2) NOT NULL', 'starts_on DATE NOT NULL', 'ends_on DATE NOT NULL',
    'KEY ix_subscriptions_status (status, ends_on)', 'CONSTRAINT fk_subscriptions_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans (id)',
    'CONSTRAINT ck_subscriptions_dates CHECK (ends_on >= starts_on)',
  ]),
  table('platform_settings', ['`key` VARCHAR(100) NOT NULL', 'value JSON NOT NULL', 'UNIQUE KEY uq_platform_settings_key (`key`)']),
  table('roles', [
    'school_id {id}', 'code VARCHAR(60) NOT NULL', 'name VARCHAR(100) NOT NULL', 'description VARCHAR(255)',
    'is_system TINYINT(1) NOT NULL DEFAULT 0', 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_roles_code (school_id, code)', 'UNIQUE KEY uq_roles_name (school_id, name)',
    'CONSTRAINT fk_roles_school FOREIGN KEY (school_id) REFERENCES schools (id)',
  ]),
  table('permissions', [
    'code VARCHAR(80) NOT NULL', 'module VARCHAR(60) NOT NULL', 'description VARCHAR(255) NOT NULL', 'scope VARCHAR(30) NOT NULL',
    'UNIQUE KEY uq_permissions_code (code)',
  ]),
  table('role_permissions', [
    'role_id {id} NOT NULL', 'permission_id {id} NOT NULL', 'UNIQUE KEY uq_role_permissions (role_id, permission_id)',
    'CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE',
    'CONSTRAINT fk_role_permissions_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE',
  ]),
  table('user_roles', [
    'user_id {id} NOT NULL', 'role_id {id} NOT NULL', 'UNIQUE KEY uq_user_roles (user_id, role_id)', 'KEY ix_user_roles_role (role_id)',
    'CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE',
    'CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id)',
  ]),
  table('refresh_tokens', [
    'user_id {id} NOT NULL', 'family_id {id} NOT NULL', 'token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL', 'expires_at DATETIME NOT NULL', 'rotated_at DATETIME',
    'revoked_at DATETIME', 'ip VARCHAR(45)', 'user_agent VARCHAR(255)',
    'UNIQUE KEY uq_refresh_hash (token_hash)', 'KEY ix_refresh_family (family_id)', 'KEY ix_refresh_user (user_id, revoked_at)', 'KEY ix_refresh_expiry (expires_at)',
    'CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE',
  ]),
  table('user_tokens', [
    'user_id {id} NOT NULL', 'purpose VARCHAR(30) NOT NULL', 'token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL', 'expires_at DATETIME NOT NULL', 'used_at DATETIME',
    'UNIQUE KEY uq_user_tokens_hash (token_hash)', 'KEY ix_user_tokens_user (user_id, purpose)',
    'CONSTRAINT fk_user_tokens_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE',
  ]),
  table('login_attempts', [
    'email VARCHAR(190) NOT NULL', 'ip VARCHAR(45) NOT NULL', 'succeeded TINYINT(1) NOT NULL',
    'KEY ix_login_email (email, created_at)', 'KEY ix_login_ip (ip, created_at)',
  ], { appendOnly: true }),
  table('audit_logs', [
    'school_id {id}', 'user_id {id}', 'user_name VARCHAR(150)', 'action VARCHAR(80) NOT NULL', 'entity_type VARCHAR(60) NOT NULL', 'entity_id VARCHAR(36)',
    'summary VARCHAR(500)', '`before` JSON', '`after` JSON', 'ip VARCHAR(45)', 'request_id VARCHAR(64)',
    'KEY ix_audit_school (school_id, created_at)', 'KEY ix_audit_entity (school_id, entity_type, entity_id, created_at)',
    'CONSTRAINT fk_audit_school FOREIGN KEY (school_id) REFERENCES schools (id)',
  ], { appendOnly: true }),
  tenantTable('files', [
    'storage_key VARCHAR(255) NOT NULL', 'original_name VARCHAR(255) NOT NULL', 'mime_type VARCHAR(100) NOT NULL', 'size INT NOT NULL',
    'category VARCHAR(30) NOT NULL', 'uploaded_by {id}', 'UNIQUE KEY uq_files_key (storage_key)', tenantFk('files', 'uploaded_by', 'users'),
  ], { softDelete: true }),
  'ALTER TABLE schools ADD CONSTRAINT fk_schools_logo FOREIGN KEY (logo_file_id) REFERENCES files (id)',
  'ALTER TABLE users ADD CONSTRAINT fk_users_avatar FOREIGN KEY (school_id, avatar_file_id) REFERENCES files (school_id, id)',
  table('grid_views', [
    'user_id {id} NOT NULL', 'module VARCHAR(60) NOT NULL', 'name VARCHAR(100) NOT NULL', 'is_default TINYINT(1) NOT NULL DEFAULT 0', 'state JSON NOT NULL',
    'UNIQUE KEY uq_grid_views (user_id, module, name)', 'CONSTRAINT fk_grid_views_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE',
  ]),
  tenantTable('sequences', ['name VARCHAR(60) NOT NULL', 'value INT NOT NULL DEFAULT 0', 'UNIQUE KEY uq_sequences_name (school_id, name)']),
  tenantTable('idempotency_keys', [
    'scope VARCHAR(60) NOT NULL', '`key` VARCHAR(100) NOT NULL', 'request_hash CHAR(64) NOT NULL', 'response JSON',
    'UNIQUE KEY uq_idempotency (school_id, scope, `key`)', 'KEY ix_idempotency_created (created_at)',
  ]),
], [
  'schools', 'users', 'school_registrations', 'subscription_plans', 'school_subscriptions', 'platform_settings', 'roles', 'permissions', 'role_permissions',
  'user_roles', 'refresh_tokens', 'user_tokens', 'login_attempts', 'audit_logs', 'files', 'grid_views', 'sequences', 'idempotency_keys',
]);
