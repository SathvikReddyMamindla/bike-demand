// Shared MySQL schema creation and seed helpers used by `npm run setup` and cloud startup (AUTO_SETUP_DB=true).
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const config = require('./config');
const { readBufferFile } = require('./services/capacity');

const file = (...parts) => path.join(config.ROOT, ...parts);

const STARTER_ACCOUNTS = [
  { name: 'Admin', email: 'admin@smartmobility.local', password: 'Admin@2026', role: 'admin' },
  { name: 'Planner', email: 'planner@smartmobility.local', password: 'Planner@2026', role: 'planner' },
  { name: 'Supervisor', email: 'supervisor@smartmobility.local', password: 'Supervisor@2026', role: 'supervisor' },
];

const DEMO_CASES = [
  ['Morning commute', 'Weekday 8 AM rush, mild weather', '2012-03-01', 8],
  ['Evening rush', 'Friday 5 PM, the busiest kind of hour', '2012-04-27', 17],
  ['Weekend afternoon', 'Sunday 2 PM in summer, leisure riding', '2012-06-24', 14],
  ['Rainy afternoon', 'Weekday 1 PM with rain', '2012-01-11', 13],
  ['Quiet overnight', 'Saturday 3 AM, close to zero demand', '2012-02-25', 3],
  ['Holiday midday', "Presidents' Day at noon", '2012-02-20', 12],
];

function readCsv(relativePath) {
  const [header, ...lines] = fs.readFileSync(file(relativePath), 'utf8').trim().split(/\r?\n/);
  const names = header.split(',');
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [names[i], value])));
}

async function insertRows(conn, table, columns, rows) {
  for (let i = 0; i < rows.length; i += 1000) {        // in chunks, to keep each statement small
    await conn.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ?`, [rows.slice(i, i + 1000)]);
  }
}

// hour.csv -> human units. Humidity 0 (impossible) is forward-filled, exactly as in the notebook.
function hourlyRows() {
  let lastHum = null;
  return readCsv('artifacts/hour.csv').map((r) => {
    const hum = Number(r.hum) === 0 ? lastHum : Number(r.hum);
    lastHum = hum;
    return [r.dteday, r.hr, r.yr, r.mnth, r.weekday, r.season, r.holiday, r.workingday, r.weathersit,
      Math.round((Number(r.temp) * 47 - 8) * 100) / 100,
      Math.round(hum * 10000) / 100,
      Math.round(Number(r.windspeed) * 67 * 10000) / 10000,
      r.cnt];
  });
}

/** Loads reference CSVs, calibrated buffer, studio samples, and starter accounts into an empty schema. */
async function seedDatabase(conn) {
  const hourly = hourlyRows();
  await insertRows(conn, 'hourly_demand',
    ['date', 'hr', 'yr', 'mnth', 'weekday', 'season', 'holiday', 'workingday', 'weathersit', 'temp', 'hum', 'windspeed', 'cnt'], hourly);

  const slots = readCsv('exports/slots.csv');
  await insertRows(conn, 'demand_profiles', ['weekday', 'hr', 'avg_demand', 'profile'],
    slots.map((s) => [s.weekday, s.hr, s.avg_demand, s.demand_profile]));

  const metrics = readCsv('exports/model_metrics.csv');
  await insertRows(conn, 'model_metrics', ['model', 'rmse', 'mae', 'r2', 'test_hours', 'test_start', 'test_end'],
    metrics.map((m) => [m.model, m.rmse, m.mae, m.r2, m.test_hours, m.test_start, m.test_end]));

  const tests = readCsv('exports/test_predictions.csv');
  await insertRows(conn, 'test_predictions', ['date', 'hr', 'actual', 'rf_pred', 'lr_pred'],
    tests.map((t) => [t.date, t.hr, t.actual, t.rf_pred, t.lr_pred]));

  await insertRows(conn, 'feature_importance', ['feature', 'importance'],
    readCsv('exports/feature_importance.csv').map((f) => [f.feature, f.importance]));

  const buffer = readBufferFile(file('exports', 'buffer.json'));
  const settings = [
    ['buffer_multiplier', String(buffer.multiplier), buffer.note],
    ['buffer_source', buffer.source, 'calibrated = from exports/buffer.json, fallback = plain 10% margin'],
  ];
  if (buffer.test_coverage !== null) {
    settings.push(['buffer_target_coverage', String(buffer.target_coverage), 'share of hours the buffer aims to cover']);
    settings.push(['buffer_test_coverage', String(buffer.test_coverage), 'share of unseen test hours actually covered']);
  }
  await insertRows(conn, 'app_settings', ['setting_key', 'setting_value', 'note'], settings);

  await insertRows(conn, 'demo_cases', ['title', 'description', 'source_date', 'source_hr'], DEMO_CASES);

  const users = [];
  for (const a of STARTER_ACCOUNTS) users.push([a.name, a.email, await bcrypt.hash(a.password, 10), a.role]);
  await insertRows(conn, 'users', ['name', 'email', 'password_hash', 'role'], users);

  console.log(`Loaded ${hourly.length} historical hours, ${slots.length} demand slots, ${tests.length} test hours, ${DEMO_CASES.length} studio samples.`);
  console.log(`Buffer: ${buffer.multiplier} (${buffer.source}).`);
}

/** Drops and recreates the configured MySQL database (local setup), then runs schema.sql and seeds data. */
async function setupDatabase() {
  const { database } = config.db;
  // a database name cannot be a `?` parameter, so it is checked against a strict pattern instead
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME may contain only letters, digits and _.');
  const conn = await mysql.createConnection({ ...config.db, database: undefined, multipleStatements: true });
  try {
    console.log(`Recreating database "${database}" (existing data is removed) ...`);
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
    await conn.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    await conn.query(`USE \`${database}\``);
    await conn.query(fs.readFileSync(file('sql', 'schema.sql'), 'utf8'));
    await seedDatabase(conn);
  } finally {
    await conn.end();
  }
}

/** Idempotent cloud initializer: creates tables and seeds data in an existing database only if uninitialized. */
async function ensureDatabase() {
  let conn;
  try {
    conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
    let hasUsers = false;
    try {
      const [rows] = await conn.query('SELECT COUNT(*) AS count FROM users');
      hasUsers = rows[0].count > 0;
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
      console.log(`Initializing schema in database "${config.db.database}" ...`);
      await conn.query(fs.readFileSync(file('sql', 'schema.sql'), 'utf8'));
    }
    if (!hasUsers) {
      console.log('Seeding initial dataset and starter accounts ...');
      await seedDatabase(conn);
    }
  } catch (error) {
    console.error(`Auto database setup skipped/failed (${error.message}).`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

module.exports = { STARTER_ACCOUNTS, setupDatabase, ensureDatabase };
