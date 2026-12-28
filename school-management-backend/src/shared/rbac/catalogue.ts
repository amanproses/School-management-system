/** Every permission in the system. Seeded into the permissions table. */
const groups = {
  'platform.dashboard': { view: 'View the platform dashboard' },
  'platform.schools': { view: 'View schools', manage: 'Activate and suspend schools' },
  'platform.registrations': { view: 'View school applications', review: 'Approve or reject applications' },
  'platform.users': { view: 'View platform users', manage: 'Manage platform users' },
  'platform.plans': { view: 'View plans and subscriptions', manage: 'Manage plans and subscriptions' },
  'platform.reports': { view: 'View platform reports' },
  'platform.audit': { view: 'View platform audit logs' },
  'platform.settings': { manage: 'Manage global settings' },

  school: { view: 'View school profile', update: 'Update school profile and onboarding' },
  user: { view: 'View users', manage: 'Create, update and deactivate users' },
  role: { view: 'View roles', manage: 'Create roles and assign permissions' },
  audit: { view: 'View the audit log' },
  academic: { view: 'View sessions, classes, sections and subjects', manage: 'Manage academic setup' },
  admission: {
    view: 'View admissions',
    create: 'Create enquiries and applications',
    update: 'Update applications',
    approve: 'Approve, reject and enrol applicants',
  },
  student: {
    view: 'View students',
    view_all: 'View students outside assigned classes',
    create: 'Register students',
    update: 'Update students',
    delete: 'Archive students',
    promote: 'Promote, transfer, graduate and withdraw students',
    documents: 'Manage student documents',
  },
  parent: { view: 'View parents', manage: 'Manage parents and link children' },
  teacher: { view: 'View teachers', create: 'Register teachers', assign: 'Assign classes and subjects' },
  employee: {
    view: 'View all staff',
    create: 'Register staff',
    update: 'Update staff',
    delete: 'Archive staff',
    'salary.view': 'View and edit salary and confidential details',
  },
  employee_attendance: { view: 'View staff attendance', mark: 'Mark staff attendance' },
  leave: { apply: 'Apply for leave', view: 'View all leave requests', approve: 'Approve or reject leave' },
  attendance: {
    view: 'View student attendance',
    view_all: 'View and mark attendance for every class',
    mark: 'Mark student attendance',
    correct: 'Correct submitted attendance',
  },
  timetable: { view: 'View timetables', manage: 'Manage timetables' },
  homework: {
    view: 'View homework',
    view_all: 'View homework for every class',
    create: 'Create homework',
    grade: 'Review and grade submissions',
    submit: 'Submit homework',
  },
  fee: {
    view: 'View fees and invoices',
    create: 'Manage fee structures and generate invoices',
    collect: 'Collect payments',
    discount: 'Manage discounts',
    waive: 'Cancel and waive invoices',
    refund: 'Refund payments',
    pay: 'Pay own or linked child invoices online',
  },
  exam: {
    view: 'View examinations and results',
    view_all: 'View marks for every class',
    create: 'Create and configure examinations',
    'marks.enter': 'Enter marks',
    approve: 'Review and approve marks',
    publish: 'Publish results',
    correct: 'Correct published marks',
  },
  library: { view: 'View the catalogue', manage: 'Manage books and copies', issue: 'Issue and return books' },
  transport: { view: 'View transport', manage: 'Manage vehicles, routes and assignments' },
  announcement: { view: 'View announcements', manage: 'Publish announcements' },
  reports: {
    view: 'View academic reports',
    financial: 'View financial reports',
    administrative: 'View administrative reports',
    export: 'Export data',
  },
} as const;

type Groups = typeof groups;
export type Permission = { [M in keyof Groups]: `${M & string}.${keyof Groups[M] & string}` }[keyof Groups];

export const permissionCatalogue = Object.entries(groups).flatMap(([module, actions]) =>
  Object.entries(actions).map(([action, description]) => ({
    code: `${module}.${action}` as Permission,
    module,
    description,
    scope: (module.startsWith('platform.') ? 'platform' : 'school') as 'platform' | 'school',
  })),
);
export const schoolPermissions = permissionCatalogue.filter((p) => p.scope === 'school').map((p) => p.code);
export const platformPermissions = permissionCatalogue.filter((p) => p.scope === 'platform').map((p) => p.code);
