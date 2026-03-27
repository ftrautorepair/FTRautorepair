'use strict';
// tests/api.test.js — integration tests for FTR Auto Repair API
// Uses Node.js built-in test runner (node --test)

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// Set a test-only env variable so the server uses a separate DB
process.env.PORT = '3099';

let server;

before(async () => {
  // Start server
  server = require('../server');
  // Allow a brief moment for the server to start
  await new Promise((resolve) => setTimeout(resolve, 300));
});

after(() => {
  if (server && server.close) server.close();
  // Clean up test DB
  const fs = require('node:fs');
  const path = require('node:path');
  const dbPath = path.join(__dirname, '..', 'appointments.db');
  try { fs.unlinkSync(dbPath); } catch (_) {}
  try { fs.unlinkSync(dbPath + '-shm'); } catch (_) {}
  try { fs.unlinkSync(dbPath + '-wal'); } catch (_) {}
});

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: 'localhost',
        port: 3099,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// ---- Service listing ----
test('GET /api/appointments/services returns service list', async () => {
  const { status, body } = await request('GET', '/api/appointments/services');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.services));
  assert.ok(body.services.length >= 4, 'Should have at least 4 service types');
  const names = body.services.map((s) => s.name);
  assert.ok(names.includes('conventional'));
  assert.ok(names.includes('full-synthetic'));
});

// ---- Available slots ----
test('GET /api/appointments/available-slots requires date param', async () => {
  const { status } = await request('GET', '/api/appointments/available-slots');
  assert.equal(status, 400);
});

test('GET /api/appointments/available-slots returns slots for a future date', async () => {
  const future = new Date();
  future.setDate(future.getDate() + 7);
  const date = future.toISOString().split('T')[0];
  const { status, body } = await request('GET', `/api/appointments/available-slots?date=${date}`);
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.available));
  assert.ok(body.available.length > 0);
});

// ---- Create appointment ----
const GOOD_APPT = {
  name: 'Jane Test',
  email: 'jane@example.com',
  phone: '555-123-4567',
  vehicle_year: 2020,
  vehicle_make: 'Toyota',
  vehicle_model: 'Camry',
  service_type: 'full-synthetic',
  appointment_date: (() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().split('T')[0];
  })(),
  appointment_time: '10:00',
  notes: 'Test booking',
};

let createdConfNum;

test('POST /api/appointments creates an appointment', async () => {
  const { status, body } = await request('POST', '/api/appointments', GOOD_APPT);
  assert.equal(status, 201);
  assert.ok(body.appointment);
  assert.ok(/^FTR-[0-9A-F]{8}$/.test(body.appointment.confirmation_number));
  assert.equal(body.appointment.name, 'Jane Test');
  assert.equal(body.appointment.service_type, 'full-synthetic');
  assert.equal(body.appointment.payment_status, 'unpaid');
  createdConfNum = body.appointment.confirmation_number;
});

test('POST /api/appointments rejects duplicate time slot', async () => {
  const { status } = await request('POST', '/api/appointments', GOOD_APPT);
  assert.equal(status, 409);
});

test('POST /api/appointments validates required fields', async () => {
  const { status, body } = await request('POST', '/api/appointments', { name: '', email: 'bad' });
  assert.equal(status, 422);
  assert.ok(Array.isArray(body.errors));
  assert.ok(body.errors.length > 0);
});

test('POST /api/appointments rejects past dates', async () => {
  const { status, body } = await request('POST', '/api/appointments', {
    ...GOOD_APPT,
    appointment_date: '2000-01-01',
    appointment_time: '09:00',
  });
  assert.equal(status, 422);
  assert.ok(body.errors || body.error);
});

// ---- Get appointment ----
test('GET /api/appointments/:confirmationNumber returns appointment', async () => {
  if (!createdConfNum) return;
  const { status, body } = await request('GET', `/api/appointments/${createdConfNum}`);
  assert.equal(status, 200);
  assert.equal(body.appointment.confirmation_number, createdConfNum);
});

test('GET /api/appointments/:confirmationNumber returns 404 for unknown', async () => {
  const { status } = await request('GET', '/api/appointments/FTR-00000000');
  assert.equal(status, 404);
});

test('GET /api/appointments/:confirmationNumber rejects invalid format', async () => {
  const { status } = await request('GET', '/api/appointments/INVALID');
  assert.equal(status, 400);
});

// ---- Static pages ----
test('GET / returns HTML home page', async () => {
  const { status, body } = await new Promise((resolve, reject) => {
    http.get('http://localhost:3099/', (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode, body: raw }));
    }).on('error', reject);
  });
  assert.equal(status, 200);
  assert.ok(body.includes('FTR Auto Repair'));
});

test('GET /appointment returns appointment HTML page', async () => {
  const { status, body } = await new Promise((resolve, reject) => {
    http.get('http://localhost:3099/appointment', (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode, body: raw }));
    }).on('error', reject);
  });
  assert.equal(status, 200);
  assert.ok(body.includes('Book Your Appointment'));
});

test('GET /payment returns payment HTML page', async () => {
  const { status, body } = await new Promise((resolve, reject) => {
    http.get('http://localhost:3099/payment', (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode, body: raw }));
    }).on('error', reject);
  });
  assert.equal(status, 200);
  assert.ok(body.includes('Pay Online'));
});

test('GET /unknown returns 404', async () => {
  const { status } = await new Promise((resolve, reject) => {
    http.get('http://localhost:3099/unknown-page', (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode, body: raw }));
    }).on('error', reject);
  });
  assert.equal(status, 404);
});
