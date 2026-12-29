type Role = 'OWNER' | 'EDITOR' | 'VIEWER'
const members: readonly Role[] = ['OWNER', 'EDITOR', 'VIEWER']
const writers: readonly Role[] = ['OWNER', 'EDITOR']
const owners: readonly Role[] = ['OWNER']

const permissions = {
  'doc.read': members,
  'member.list': members,
  'revision.read': members,
  presence: members,
  'doc.write': writers,
  'doc.rename': writers,
  'revision.create': writers,
  'revision.restore': writers,
  'member.manage': owners,
  'doc.delete': owners,
}

export type Action = keyof typeof permissions

export function can(role: Role, action: Action) {
  return permissions[action].includes(role)
}
