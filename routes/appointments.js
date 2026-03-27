'use strict';

const express = require('express');
const { body, param, validationResult } = require('express-validator');
const crypto = require('crypto');
const { getDb } = require('../database/db');

const router = express.Router();

function generateConfirmationNumber() {
  return 'FTR-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

// GET /api/appointments/services - list available services & prices
router.get('/services', (req, res) => {
  try {
    const db = getDb();
    const services = db.prepare('SELECT * FROM service_prices ORDER BY price_cents').all();
    res.json({ services });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to retrieve services.' });
  }
});

// GET /api/appointments/available-slots - return available time slots for a given date
router.get('/available-slots', (req, res) => {
  const { date } = req.query;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Invalid or missing date parameter (YYYY-MM-DD).' });
  }

  const allSlots = [
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '13:00', '13:30', '14:00', '14:30',
    '15:00', '15:30', '16:00', '16:30',
  ];

  try {
    const db = getDb();
    const booked = db
      .prepare(
        "SELECT appointment_time FROM appointments WHERE appointment_date = ? AND status != 'cancelled'"
      )
      .all(date)
      .map((r) => r.appointment_time);

    const available = allSlots.filter((slot) => !booked.includes(slot));
    res.json({ date, available });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to retrieve available slots.' });
  }
});

// POST /api/appointments - create a new appointment
router.post(
  '/',
  [
    body('name').trim().notEmpty().withMessage('Name is required.').escape(),
    body('email').isEmail().withMessage('Valid email is required.').normalizeEmail(),
    body('phone')
      .trim()
      .matches(/^[\d\s\-().+]{7,20}$/)
      .withMessage('Valid phone number is required.'),
    body('vehicle_year')
      .isInt({ min: 1960, max: new Date().getFullYear() + 1 })
      .withMessage('Valid vehicle year is required.'),
    body('vehicle_make').trim().notEmpty().withMessage('Vehicle make is required.').escape(),
    body('vehicle_model').trim().notEmpty().withMessage('Vehicle model is required.').escape(),
    body('service_type')
      .trim()
      .isIn(['conventional', 'synthetic-blend', 'full-synthetic', 'high-mileage'])
      .withMessage('Invalid service type.'),
    body('appointment_date')
      .matches(/^\d{4}-\d{2}-\d{2}$/)
      .withMessage('Invalid appointment date (YYYY-MM-DD).'),
    body('appointment_time')
      .matches(/^\d{2}:\d{2}$/)
      .withMessage('Invalid appointment time (HH:MM).'),
    body('notes').optional().trim().isLength({ max: 500 }).escape(),
  ],
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const {
      name, email, phone,
      vehicle_year, vehicle_make, vehicle_model,
      service_type, appointment_date, appointment_time, notes,
    } = req.body;

    // Validate date is not in the past
    const today = new Date().toISOString().split('T')[0];
    if (appointment_date < today) {
      return res.status(422).json({ errors: [{ msg: 'Appointment date cannot be in the past.' }] });
    }

    try {
      const db = getDb();

      // Check slot is still available
      const existing = db
        .prepare(
          "SELECT id FROM appointments WHERE appointment_date = ? AND appointment_time = ? AND status != 'cancelled'"
        )
        .get(appointment_date, appointment_time);
      if (existing) {
        return res.status(409).json({ error: 'This time slot is no longer available.' });
      }

      // Get price
      const service = db
        .prepare('SELECT price_cents FROM service_prices WHERE name = ?')
        .get(service_type);
      if (!service) {
        return res.status(400).json({ error: 'Unknown service type.' });
      }

      const confirmation_number = generateConfirmationNumber();

      db.prepare(`
        INSERT INTO appointments
          (confirmation_number, name, email, phone, vehicle_year, vehicle_make,
           vehicle_model, service_type, appointment_date, appointment_time, notes, amount_cents)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        confirmation_number, name, email, phone,
        vehicle_year, vehicle_make, vehicle_model,
        service_type, appointment_date, appointment_time,
        notes || null, service.price_cents
      );

      const appointment = db
        .prepare('SELECT * FROM appointments WHERE confirmation_number = ?')
        .get(confirmation_number);

      res.status(201).json({ appointment });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to create appointment.' });
    }
  }
);

// GET /api/appointments/:confirmationNumber - look up appointment
router.get(
  '/:confirmationNumber',
  [
    param('confirmationNumber')
      .matches(/^FTR-[0-9A-F]{8}$/)
      .withMessage('Invalid confirmation number format.'),
  ],
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const db = getDb();
      const appointment = db
        .prepare('SELECT * FROM appointments WHERE confirmation_number = ?')
        .get(req.params.confirmationNumber);

      if (!appointment) {
        return res.status(404).json({ error: 'Appointment not found.' });
      }
      res.json({ appointment });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to retrieve appointment.' });
    }
  }
);

module.exports = router;
