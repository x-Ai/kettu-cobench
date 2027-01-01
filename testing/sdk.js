// Both releases call the SDK 1.1.0. Pin the host commit and verify Git blob ids,
// including the tool permissions table, before loading the test harness.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'

const releases = {
  'v0.1.108': {
    commit: '2f4d4a98e03c388f7e0931f6aa424295f120d2bc',
    'testing.mjs': 'b591822ce743c8480a6711e66280159650e84798',
    'checks.mjs': '2da876f04cdb4389eddad062e889c1eb406ee2da',
    'kettu-tools.json': 'de59358519f9780ccff0ea5057fa666f2a907430'
  },
  'v0.2.3': {
    commit: '2d03a949cc7f41377660ed946d9c2027c99394b6',
    'testing.mjs': '4cd571c5e5dbe2ae8c458f4e6a1800d62d87486e',
    'checks.mjs': '8b9e00cd9daa95c4687166c01dccaa3f685a4e98',
    'kettu-tools.json': '2a7c4e70afc5f8787c44770c44ba11f01de48e32'
  }
}
const checking = process.argv.includes('--types')
const version = checking ? 'v0.2.3' : process.env.KETTU_VERSION || 'v0.2.3'
if (!Object.hasOwn(releases, version)) throw Error('Unsupported KETTU_VERSION: ' + version)
const { commit, ...files } = releases[version]
const cache = new URL('../node_modules/.cobench/' + commit + '/', import.meta.url)
const source = 'https://raw.githubusercontent.com/KettuAI/Kettu/' + commit + '/packages/plugin-api/'
const blob = data => createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex')

await mkdir(cache, { recursive: true })
await Promise.all(Object.entries({
  ...files,
  ...(checking && {
    'index.d.ts': 'f229e95f0eb65a58a07bca20efc087780bcd78c4',
    'files.d.ts': 'dd564a06c41db1e41c4b47350b637b17ad426ba0'
  }),
  'testing-background.mjs': '700f6637d512b73a7e3eb60f999fad4d1dd6e67e',
  'testing-computer.mjs': '459f5233b94173af8dc6ed60dc604ef3fe9deb9d',
  'testing-sessions.mjs': '93eba553c59a1eeff1320b82f70e4ba5a97f2dc3',
  'testing-tools.mjs': '59883ce630da1b4b3fe64cf5ac956aba431996b2'
}).map(async ([file, expected]) => {
  const path = new URL(file, cache)
  const cached = await readFile(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (cached && blob(cached) === expected) return
  const response = await fetch(source + file, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error(response.status + ' fetching ' + source + file)
  const data = Buffer.from(await response.arrayBuffer())
  if (blob(data) !== expected) throw Error('Unexpected SDK content: ' + file)
  const temp = new URL(file + '.' + process.pid, cache)
  await writeFile(temp, data)
  await rename(temp, path)
}))

export const { loadPlugin, loadPluginFromSource } = await import(new URL('testing.mjs', cache))
export const { sessions: sessionChecks } = await import(new URL('checks.mjs', cache))
