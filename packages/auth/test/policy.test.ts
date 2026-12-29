import { expect, it } from 'vitest'
import { can, type Action } from '../src/policy.js'

const matrix: Record<Action, [boolean, boolean, boolean]> = {
  'doc.read': [true, true, true],
  'member.list': [true, true, true],
  'revision.read': [true, true, true],
  presence: [true, true, true],
  'doc.write': [true, true, false],
  'doc.rename': [true, true, false],
  'revision.create': [true, true, false],
  'revision.restore': [true, true, false],
  'member.manage': [true, false, false],
  'doc.delete': [true, false, false],
}
for (const action of Object.keys(matrix) as Action[]) {
  for (const [index, role] of (['OWNER', 'EDITOR', 'VIEWER'] as const).entries()) {
    it(role + ' × ' + action, () => expect(can(role, action)).toBe(matrix[action][index]))
  }
}
