import { z } from 'zod'
import { Uuid } from './auth.js'

export const Role = z.enum(['OWNER', 'EDITOR', 'VIEWER'])
export const Title = z.string().trim().min(1).max(200)
export const DocumentDto = z.object({
  id: Uuid,
  title: Title,
  role: Role,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const ListQuery = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() })
export const DocumentPage = page(DocumentDto)
export type DocumentDto = z.infer<typeof DocumentDto>
export type DocumentPage = z.infer<typeof DocumentPage>
