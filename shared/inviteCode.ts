/** People type codes in lower case, with spaces or dashes. */
export const cleanInviteCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, '')
