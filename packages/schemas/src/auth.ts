import { z } from 'zod'

export const Uuid = z.uuid()
export const Email = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const Password = z.string().min(12).max(128)
export const Name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{C}]+$/u)
export const RegisterBody = z.strictObject({ email: Email, password: Password, displayName: Name })
export const LoginBody = z.strictObject({ email: Email, password: z.string().min(1).max(128) })
export const UserDto = z.object({ id: Uuid, email: Email, displayName: Name })
export const UserResponse = z.object({ user: UserDto })
export type RegisterBody = z.infer<typeof RegisterBody>
export type LoginBody = z.infer<typeof LoginBody>
export type UserDto = z.infer<typeof UserDto>
