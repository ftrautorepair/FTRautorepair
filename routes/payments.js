'use strict';

const express = require('express');
const { body, validationResult } = require('express-validator');
const { getDb } = require('../database/db');

const router = express.Router();

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_your_')) {
    return null;
  }
  return require('stripe')(key);
}

// POST /api/payments/create-payment-intent
// Creates a Stripe PaymentIntent for a given appointment
router.post(
  '/create-payment-intent',
  [
    body('confirmation_number')
      .matches(/^FTR-[0-9A-F]{8}$/)
      .withMessage('Invalid confirmation number.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { confirmation_number } = req.body;

    try {
      const db = getDb();
      const appointment = db
        .prepare('SELECT * FROM appointments WHERE confirmation_number = ?')
        .get(confirmation_number);

      if (!appointment) {
        return res.status(404).json({ error: 'Appointment not found.' });
      }
      if (appointment.payment_status === 'paid') {
        return res.status(409).json({ error: 'This appointment has already been paid.' });
      }

      const stripe = getStripe();
      if (!stripe) {
        // Demo mode: simulate success when no Stripe keys are configured
        db.prepare(
          "UPDATE appointments SET payment_status = 'demo-paid' WHERE confirmation_number = ?"
        ).run(confirmation_number);
        return res.json({
          demo: true,
          message: 'Demo mode: Stripe keys not configured. Payment simulated.',
          confirmation_number,
        });
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: appointment.amount_cents,
        currency: 'usd',
        metadata: {
          confirmation_number: appointment.confirmation_number,
          customer_name: appointment.name,
          customer_email: appointment.email,
          service_type: appointment.service_type,
        },
        receipt_email: appointment.email,
      });

      // Store the payment intent id
      db.prepare(
        'UPDATE appointments SET payment_intent_id = ? WHERE confirmation_number = ?'
      ).run(paymentIntent.id, confirmation_number);

      res.json({
        clientSecret: paymentIntent.client_secret,
        amount: appointment.amount_cents,
        publishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to create payment intent.' });
    }
  }
);

// POST /api/payments/webhook - Stripe webhook to confirm payment
router.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  const stripe = getStripe();
  if (!stripe || !webhookSecret || webhookSecret.startsWith('whsec_your_')) {
    return res.json({ received: true });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'payment_intent.succeeded') {
    const paymentIntent = event.data.object;
    const db = getDb();
    db.prepare(
      "UPDATE appointments SET payment_status = 'paid', status = 'confirmed' WHERE payment_intent_id = ?"
    ).run(paymentIntent.id);
    console.log('Payment succeeded for intent:', paymentIntent.id);
  }

  res.json({ received: true });
});

// POST /api/payments/confirm - called from client after successful Stripe payment
router.post(
  '/confirm',
  [
    body('confirmation_number')
      .matches(/^FTR-[0-9A-F]{8}$/)
      .withMessage('Invalid confirmation number.'),
    body('payment_intent_id')
      .matches(/^pi_[A-Za-z0-9_]+$/)
      .withMessage('Invalid payment intent ID.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { confirmation_number, payment_intent_id } = req.body;

    try {
      const stripe = getStripe();
      if (!stripe) {
        return res.status(400).json({ error: 'Payment processing not configured.' });
      }

      const paymentIntent = await stripe.paymentIntents.retrieve(payment_intent_id);
      if (paymentIntent.status !== 'succeeded') {
        return res.status(400).json({ error: 'Payment has not succeeded.' });
      }

      const db = getDb();
      db.prepare(
        "UPDATE appointments SET payment_status = 'paid', status = 'confirmed' WHERE confirmation_number = ? AND payment_intent_id = ?"
      ).run(confirmation_number, payment_intent_id);

      res.json({ success: true, message: 'Payment confirmed.' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to confirm payment.' });
    }
  }
);

module.exports = router;
