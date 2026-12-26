import { createHash } from 'node:crypto'

/** Largest script file the dashboard, the sync and the API take. */
export const SCRIPT_MAX_BYTES = 300_000
/** Earlier versions kept on the server for each file. The oldest goes first. */
export const SCRIPT_VERSIONS_KEPT = 40
/** `file.md` or `folder/file.md`. Never a way out of the scripts folder. */
export const SCRIPT_FILE_PATTERN = /^(?!\.)[^/\\\0]+(?:\/(?!\.)[^/\\\0]+)?(?<=\.md)$/i

/** Changes with any character of the file. The Mac, the dashboard and the API compare these, never dates. */
export const scriptRev = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
/** One document per file name, so sending a file again can only update it. macOS may spell é in two ways: both are one file. */
export const scriptFileId = (file: string) => `SF-${createHash('sha256').update(file.normalize('NFC')).digest('hex').slice(0, 12)}`
