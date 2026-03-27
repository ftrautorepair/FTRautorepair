'use strict';

const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'appointments.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      confirmation_number TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      vehicle_year INTEGER NOT NULL,
      vehicle_make TEXT NOT NULL,
      vehicle_model TEXT NOT NULL,
      service_type TEXT NOT NULL,
      appointment_date TEXT NOT NULL,
      appointment_time TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      payment_intent_id TEXT,
      amount_cents INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS service_prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL,
      price_cents INTEGER NOT NULL
    );
  `);

  // Seed service prices if table is empty
  const count = db.prepare('SELECT COUNT(*) as c FROM service_prices').get();
  if (count.c === 0) {
    const insert = db.prepare(
      'INSERT INTO service_prices (name, description, price_cents) VALUES (?, ?, ?)'
    );
    const insertMany = db.transaction((services) => {
      for (const s of services) {
        insert.run(s.name, s.description, s.price_cents);
      }
    });
    insertMany([
      {
        name: 'conventional',
        description: 'Conventional Oil Change (up to 5 qts)',
        price_cents: 3999,
      },
      {
        name: 'synthetic-blend',
        description: 'Synthetic Blend Oil Change (up to 5 qts)',
        price_cents: 5499,
      },
      {
        name: 'full-synthetic',
        description: 'Full Synthetic Oil Change (up to 5 qts)',
        price_cents: 7999,
      },
      {
        name: 'high-mileage',
        description: 'High-Mileage Oil Change (75k+ miles)',
        price_cents: 6999,
      },
    ]);
  }
}

module.exports = { getDb };
