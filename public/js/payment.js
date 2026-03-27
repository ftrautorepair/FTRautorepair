'use strict';
/* global Stripe, fetch, URLSearchParams */

// ============================================================
// payment.js – Online payment flow using Stripe Elements
// ============================================================

const lookupCard    = document.getElementById('lookupCard');
const paymentCard   = document.getElementById('paymentCard');
const paymentAlert  = document.getElementById('paymentAlert');
const lookupBtn     = document.getElementById('lookupBtn');
const confInput     = document.getElementById('confNumber');
const payBtn        = document.getElementById('payBtn');
const paySpinner    = document.getElementById('paySpinner');
const demoNotice    = document.getElementById('demoNotice');
const cardErrors    = document.getElementById('card-errors');

let currentAppointment = null;
let stripe = null;
let elements = null;
let paymentElement = null;
let isDemo = false;

// ---- Pre-fill from URL ?conf= ----
(function checkUrl() {
  const params = new URLSearchParams(window.location.search);
  const conf = params.get('conf');
  if (conf) {
    confInput.value = conf;
  }
})();

// ---- Lookup appointment ----
lookupBtn.addEventListener('click', () => lookupAppointment());
confInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') lookupAppointment(); });

async function lookupAppointment() {
  const confNum = confInput.value.trim().toUpperCase();
  const confErr = document.getElementById('conf-error');

  if (!confNum || !/^FTR-[0-9A-F]{8}$/.test(confNum)) {
    confErr.textContent = 'Please enter a valid confirmation number (e.g. FTR-A1B2C3D4).';
    confErr.classList.remove('d-none');
    confInput.classList.add('is-invalid');
    return;
  }
  confErr.classList.add('d-none');
  confInput.classList.remove('is-invalid');

  lookupBtn.disabled = true;
  lookupBtn.innerHTML = '<span class="spinner"></span> Looking up…';

  try {
    const res = await fetch(`/api/appointments/${confNum}`);
    const data = await res.json();

    if (!res.ok) {
      showAlert(data.error || 'Appointment not found.', 'danger');
      lookupBtn.disabled = false;
      lookupBtn.textContent = 'Look Up Appointment';
      return;
    }

    const appt = data.appointment;

    if (appt.payment_status === 'paid') {
      showAlert('✅ This appointment has already been paid. See you soon!', 'success');
      lookupBtn.disabled = false;
      lookupBtn.textContent = 'Look Up Appointment';
      return;
    }

    currentAppointment = appt;
    populateOrderSummary(appt);
    await initPaymentForm(appt);

  } catch (err) {
    showAlert('Network error. Please try again.', 'danger');
    lookupBtn.disabled = false;
    lookupBtn.textContent = 'Look Up Appointment';
  }
}

// ---- Populate order summary ----
const SERVICE_LABELS = {
  'conventional':    'Conventional Oil Change',
  'synthetic-blend': 'Synthetic Blend Oil Change',
  'full-synthetic':  'Full Synthetic Oil Change',
  'high-mileage':    'High-Mileage Oil Change',
};

function formatDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[parseInt(m,10)-1]} ${parseInt(day,10)}, ${y}`;
}
function formatTime(t) {
  if (!t) return '';
  const [h, min] = t.split(':').map(Number);
  return `${(h % 12) || 12}:${String(min).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

function populateOrderSummary(appt) {
  const tbody = document.querySelector('#paymentSummaryTable tbody');
  const rows = [
    ['Appointment', `${formatDate(appt.appointment_date)} at ${formatTime(appt.appointment_time)}`],
    ['Service',     SERVICE_LABELS[appt.service_type] || appt.service_type],
    ['Vehicle',     `${appt.vehicle_year} ${appt.vehicle_make} ${appt.vehicle_model}`],
    ['Customer',    appt.name],
  ];
  tbody.innerHTML = rows.map(([k, v]) =>
    `<tr><td>${k}</td><td>${escHtml(v)}</td></tr>`
  ).join('');
  document.getElementById('paymentTotal').textContent =
    '$' + (appt.amount_cents / 100).toFixed(2);
}

// ---- Init Stripe payment element ----
async function initPaymentForm(appt) {
  try {
    const res = await fetch('/api/payments/create-payment-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation_number: appt.confirmation_number }),
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert(data.error || 'Failed to initialize payment.', 'danger');
      lookupBtn.disabled = false;
      lookupBtn.textContent = 'Look Up Appointment';
      return;
    }

    // Switch to payment card
    lookupCard.classList.add('d-none');
    paymentCard.classList.remove('d-none');

    if (data.demo) {
      // Demo mode
      isDemo = true;
      demoNotice.classList.remove('d-none');
      document.getElementById('payment-element').innerHTML =
        '<p style="padding:0.5rem 0; color:var(--muted);">Demo mode – no card details required.</p>';
      return;
    }

    // Real Stripe setup
    stripe = Stripe(data.publishableKey);
    elements = stripe.elements({ clientSecret: data.clientSecret });
    paymentElement = elements.create('payment', {
      layout: 'tabs',
    });
    paymentElement.mount('#payment-element');
    paymentElement.on('change', (event) => {
      cardErrors.textContent = event.error ? event.error.message : '';
    });

  } catch (err) {
    showAlert('Failed to initialize payment form. Please try again.', 'danger');
    lookupBtn.disabled = false;
    lookupBtn.textContent = 'Look Up Appointment';
  }
}

// ---- Pay button ----
payBtn.addEventListener('click', async () => {
  payBtn.disabled = true;
  paySpinner.classList.remove('d-none');
  cardErrors.textContent = '';

  if (isDemo) {
    // Simulate payment
    await new Promise((r) => setTimeout(r, 1200));
    showAlert('✅ Demo payment successful! Your appointment is confirmed.', 'success');
    paymentCard.classList.add('d-none');
    return;
  }

  if (!stripe || !elements) {
    showAlert('Payment form not ready. Please refresh and try again.', 'danger');
    payBtn.disabled = false;
    paySpinner.classList.add('d-none');
    return;
  }

  try {
    const { error } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: window.location.origin + '/confirmation?paid=1',
      },
    });

    if (error) {
      cardErrors.textContent = error.message;
      payBtn.disabled = false;
      paySpinner.classList.add('d-none');
    }
    // If no error, Stripe will redirect to return_url
  } catch (err) {
    showAlert('Payment failed. Please try again.', 'danger');
    payBtn.disabled = false;
    paySpinner.classList.add('d-none');
  }
});

// ---- Helpers ----
function showAlert(msg, type) {
  paymentAlert.className = `alert alert-${type}`;
  paymentAlert.textContent = msg;
  paymentAlert.classList.remove('d-none');
  paymentAlert.scrollIntoView({ behavior: 'smooth' });
}
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
