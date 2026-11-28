import { spawnSync } from 'node:child_process'
import path from 'node:path'

const isWindows = process.platform === 'win32'
const configuredPython = process.env.PYTHON_PATH
const candidates = configuredPython
  ? [{ command: configuredPython, prefixArgs: [] }]
  : isWindows
    ? [
        { command: 'py', prefixArgs: ['-3'] },
        { command: 'python', prefixArgs: [] },
      ]
    : [
        { command: 'python3', prefixArgs: [] },
        { command: 'python', prefixArgs: [] },
      ]

const selected = candidates.find(({ command, prefixArgs }) => {
  const result = spawnSync(command, [...prefixArgs, '--version'], { stdio: 'ignore' })
  return !result.error && result.status === 0
})

if (!selected) {
  throw new Error('Python 3 was not found. Install Python or set PYTHON_PATH.')
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

run(selected.command, [...selected.prefixArgs, '-m', 'venv', '.venv'])

const venvPython = isWindows
  ? path.join('.venv', 'Scripts', 'python.exe')
  : path.join('.venv', 'bin', 'python')

run(venvPython, ['-m', 'pip', 'install', '-r', path.join('python', 'requirements.txt')])
