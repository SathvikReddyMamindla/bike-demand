// npm run setup: one command that prepares a machine.
//   1. Python virtual environment (.venv) with the pinned packages from requirements.txt
//   2. Drops and recreates the MySQL database from sql/schema.sql
//   3. Loads hour.csv and the notebook exports, the buffer, the six studio samples and the starter accounts
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const config = require('./config');
const { STARTER_ACCOUNTS, setupDatabase } = require('./db-init');

const file = (...parts) => path.join(config.ROOT, ...parts);

// ---------------------------------------------------------------- step 1: Python
function run(command, args) {
  const result = spawnSync(command, args, { cwd: config.ROOT, stdio: 'inherit' });
  return result.status === 0;
}

function findPython() {
  const candidates = process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]];
  return candidates.find(([cmd, pre]) => spawnSync(cmd, [...pre, '--version'], { stdio: 'ignore' }).status === 0);
}

function setupPython() {
  const venvPython = process.platform === 'win32' ? file('.venv', 'Scripts', 'python.exe') : file('.venv', 'bin', 'python');
  if (!fs.existsSync(venvPython)) {
    const python = findPython();
    if (!python) {
      console.warn('! Python 3.10-3.13 was not found. Install it, then run npm run setup again.');
      return;
    }
    console.log('Creating the Python virtual environment (.venv) ...');
    if (!run(python[0], [...python[1], '-m', 'venv', '.venv'])) return console.warn('! Could not create .venv.');
  }
  const ready = spawnSync(venvPython, ['-c', 'import sklearn, pandas, fastapi, uvicorn, joblib'], { stdio: 'ignore' }).status === 0;
  if (ready) return console.log('Python packages: already installed.');
  console.log('Installing the Python packages (scikit-learn 1.6.1, pandas, numpy, fastapi, uvicorn) ...');
  if (!run(venvPython, ['-m', 'pip', 'install', '-r', 'requirements.txt'])) console.warn('! pip install failed; see the messages above.');
}

async function main() {
  if (!fs.existsSync(file('.env'))) {
    fs.copyFileSync(file('.env.example'), file('.env'));
    console.log('Created .env from .env.example. Edit DB_PASSWORD there if MySQL needs one, then run npm run setup again.');
  }
  setupPython();
  try {
    await setupDatabase();
  } catch (error) {
    console.error(`\nDatabase setup failed: ${error.message}`);
    console.error('Check that MySQL 8 is running and that DB_HOST, DB_PORT, DB_USER and DB_PASSWORD in .env are right.');
    process.exit(1);
  }
  console.log('\nStarter accounts:');
  for (const a of STARTER_ACCOUNTS) console.log(`  ${a.role.padEnd(10)} ${a.email.padEnd(32)} ${a.password}`);
  console.log('\nSetup complete. Start the app with: npm start');
}

main();
