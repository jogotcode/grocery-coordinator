import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { badText } from '../shared/names.js'
import { nameMessage, NOT_FOUND_MESSAGE } from '../shared/rules.js'

export class AppError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) {
    super(message)
  }
}

export const notFound = () => new AppError(404, 'not_found', NOT_FOUND_MESSAGE)

export const noHousehold = () => new AppError(409, 'no_household', 'Join or start a household first.')

/** Postgres refused a row because something it points to has been deleted. */
export const isMissingReference = (err: unknown) => (err as { code?: unknown } | null)?.code === '23503'

export function sendError(reply: FastifyReply, err: AppError) {
  return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
}

export function errorHandler(err: FastifyError | AppError, req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof AppError) return sendError(reply, err)
  const status = err.statusCode ?? 500
  if (status === 413) {
    const isFile = req.headers['content-type']?.startsWith('image/')
    const message = isFile ? 'That file is too large.' : 'That is too much to send at once.'
    return sendError(reply, new AppError(413, 'too_large', message))
  }
  if (status >= 400 && status < 500) {
    return sendError(reply, new AppError(status, 'bad_request', 'That request could not be read.'))
  }
  console.error(err)
  return sendError(reply, new AppError(500, 'server_error', 'Something went wrong. Please try again.'))
}

/** Checks input against a schema; the first problem's message is what the person sees. */
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  throw new AppError(400, 'invalid', result.error.issues[0]?.message ?? 'Check what you entered.')
}

/** Postgres text cannot hold a NUL character, nor half a character. */
export const storable = (value: string) => !badText(value)

export function nameSchema(label: string, max: number) {
  const message = nameMessage(label, max)
  return z.string(message).trim().min(1, message).max(max, message).refine(storable, message)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** An id that is not a uuid matches nothing, and must not reach the database. */
export function checkId(id: string): string {
  if (!UUID.test(id)) throw notFound()
  return id
}
