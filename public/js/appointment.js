'use strict';
/* global fetch, sessionStorage, URLSearchParams */

// ============================================================
// appointment.js – Multi-step appointment booking form logic
// ============================================================

const SERVICE_LABELS = {
  'conventional':    'Conventional Oil Change',
  'synthetic-blend': 'Synthetic Blend Oil Change',
  'full-synthetic':  'Full Synthetic Oil Change',
  'high-mileage':    'High-Mileage Oil Change',
};

let services = [];
let selectedService = null;
let selectedTime = null;
let currentStep = 1;

// ---- DOM references ----
const form           = document.getElementById('appointmentForm');
const formAlert      = document.getElementById('formAlert');
const serviceOptions = document.getElementById('serviceOptions');
const timeGrid       = document.getElementById('timeGrid');
const timeHint       = document.getElementById('timeSlotHint');
const dateInput      = document.getElementById('appointment_date');
const summaryBody    = document.getElementById('summaryBody');
const submitBtn      = document.getElementById('submitBtn');

// ---- Populate year select ----
(function populateYears() {
  const sel = document.getElementById('vehicle_year');
  const max = new Date().getFullYear() + 1;
  for (let y = max; y >= 1960; y--) {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    sel.appendChild(opt);
  }
})();

// ---- Set minimum date to today ----
(function setMinDate() {
  const today = new Date().toISOString().split('T')[0];
  dateInput.min = today;
})();

// ---- Pre-select service from URL ----
(function checkUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const svc = params.get('service');
  if (svc && SERVICE_LABELS[svc]) {
    selectedService = svc;
  }
})();

// ---- Load services from API ----
async function loadServices() {
  try {
    const res = await fetch('/api/appointments/services');
    const data = await res.json();
    services = data.services || [];
    renderServiceOptions();
  } catch (e) {
    console.error('Failed to load services:', e);
  }
}

function renderServiceOptions() {
  serviceOptions.innerHTML = '';
  services.forEach((svc) => {
    const div = document.createElement('div');
    div.className = 'service-option' + (selectedService === svc.name ? ' selected' : '');
    div.dataset.name = svc.name;
    div.innerHTML = `
      <h4>${svc.description}</h4>
      <div class="svc-price">$${(svc.price_cents / 100).toFixed(2)}</div>
      <div class="svc-desc">Includes filter &amp; 20-point inspection</div>
    `;
    div.addEventListener('click', () => {
      document.querySelectorAll('.service-option').forEach((el) => el.classList.remove('selected'));
      div.classList.add('selected');
      selectedService = svc.name;
      hideError('service-error');
    });
    serviceOptions.appendChild(div);
  });
}

// ---- Fetch time slots ----
async function loadTimeSlots(date) {
  timeGrid.classList.add('d-none');
  timeHint.textContent = 'Loading available times…';
  timeHint.classList.remove('d-none');

  try {
    const res = await fetch(`/api/appointments/available-slots?date=${date}`);
    const data = await res.json();

    if (!data.available || data.available.length === 0) {
      timeHint.textContent = 'No available times for this date. Please choose another day.';
      selectedTime = null;
      return;
    }

    timeHint.classList.add('d-none');
    timeGrid.innerHTML = '';
    timeGrid.classList.remove('d-none');

    data.available.forEach((slot) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'time-btn' + (selectedTime === slot ? ' selected' : '');
      btn.textContent = formatTime(slot);
      btn.dataset.time = slot;
      btn.addEventListener('click', () => {
        document.querySelectorAll('.time-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedTime = slot;
        hideError('time-error');
      });
      timeGrid.appendChild(btn);
    });
  } catch (e) {
    timeHint.textContent = 'Failed to load available times. Please try again.';
    console.error(e);
  }
}

dateInput.addEventListener('change', () => {
  selectedTime = null;
  if (dateInput.value) {
    loadTimeSlots(dateInput.value);
  }
});

// ---- Step navigation ----
function goToStep(n) {
  document.querySelectorAll('.step-panel').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.step').forEach((s) => s.classList.remove('active'));
  document.getElementById(`panel-${n}`).classList.add('active');
  document.getElementById(`step-tab-${n}`).classList.add('active');
  // Mark previous steps complete
  for (let i = 1; i < n; i++) {
    document.getElementById(`step-tab-${i}`).classList.add('completed');
  }
  currentStep = n;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---- Validation helpers ----
function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) { el.textContent = msg; el.classList.remove('d-none'); }
  const field = el && el.previousElementSibling;
  if (field && field.classList.contains('form-control')) field.classList.add('is-invalid');
}
function hideError(id) {
  const el = document.getElementById(id);
  if (el) { el.textContent = ''; el.classList.add('d-none'); }
  const field = el && el.previousElementSibling;
  if (field && field.classList.contains('form-control')) field.classList.remove('is-invalid');
}
function clearAllErrors() {
  ['name-error','email-error','phone-error','year-error','make-error','model-error',
   'service-error','date-error','time-error'].forEach(hideError);
}

function validateStep1() {
  let ok = true;
  const name = document.getElementById('name').value.trim();
  const email = document.getElementById('email').value.trim();
  const phone = document.getElementById('phone').value.trim();

  if (!name) { showError('name-error', 'Name is required.'); ok = false; }
  else hideError('name-error');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showError('email-error', 'A valid email is required.'); ok = false;
  } else hideError('email-error');

  if (!phone || phone.replace(/\D/g, '').length < 7) {
    showError('phone-error', 'A valid phone number is required.'); ok = false;
  } else hideError('phone-error');

  return ok;
}

function validateStep2() {
  let ok = true;
  const make  = document.getElementById('vehicle_make').value.trim();
  const model = document.getElementById('vehicle_model').value.trim();

  if (!make) { showError('make-error', 'Vehicle make is required.'); ok = false; }
  else hideError('make-error');

  if (!model) { showError('model-error', 'Vehicle model is required.'); ok = false; }
  else hideError('model-error');

  return ok;
}

function validateStep3() {
  let ok = true;

  if (!selectedService) {
    const el = document.getElementById('service-error');
    el.textContent = 'Please select a service.'; el.classList.remove('d-none');
    ok = false;
  } else hideError('service-error');

  if (!dateInput.value) {
    showError('date-error', 'Please select a date.'); ok = false;
  } else hideError('date-error');

  if (!selectedTime) {
    const el = document.getElementById('time-error');
    el.textContent = 'Please select a time slot.'; el.classList.remove('d-none');
    ok = false;
  } else hideError('time-error');

  return ok;
}

// ---- Step buttons ----
document.getElementById('next1').addEventListener('click', () => {
  if (validateStep1()) goToStep(2);
});
document.getElementById('back2').addEventListener('click', () => goToStep(1));
document.getElementById('next2').addEventListener('click', () => {
  if (validateStep2()) goToStep(3);
});
document.getElementById('back3').addEventListener('click', () => goToStep(2));
document.getElementById('next3').addEventListener('click', () => {
  if (validateStep3()) {
    buildSummary();
    goToStep(4);
  }
});
document.getElementById('back4').addEventListener('click', () => goToStep(3));

// ---- Build review summary ----
function buildSummary() {
  const svcObj = services.find((s) => s.name === selectedService) || {};
  const rows = [
    ['Name',    document.getElementById('name').value.trim()],
    ['Email',   document.getElementById('email').value.trim()],
    ['Phone',   document.getElementById('phone').value.trim()],
    ['Vehicle', `${document.getElementById('vehicle_year').value} ${document.getElementById('vehicle_make').value.trim()} ${document.getElementById('vehicle_model').value.trim()}`],
    ['Service', svcObj.description || selectedService],
    ['Date',    formatDisplayDate(dateInput.value)],
    ['Time',    formatTime(selectedTime)],
    ['Amount',  svcObj.price_cents ? `$${(svcObj.price_cents / 100).toFixed(2)}` : '—'],
  ];
  summaryBody.innerHTML = rows.map(([label, val]) =>
    `<tr><td>${label}</td><td>${escHtml(val)}</td></tr>`
  ).join('');
}

// ---- Form submit ----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span class="spinner"></span> Booking…';
  formAlert.classList.add('d-none');

  const payload = {
    name:             document.getElementById('name').value.trim(),
    email:            document.getElementById('email').value.trim(),
    phone:            document.getElementById('phone').value.trim(),
    vehicle_year:     parseInt(document.getElementById('vehicle_year').value, 10),
    vehicle_make:     document.getElementById('vehicle_make').value.trim(),
    vehicle_model:    document.getElementById('vehicle_model').value.trim(),
    service_type:     selectedService,
    appointment_date: dateInput.value,
    appointment_time: selectedTime,
    notes:            document.getElementById('notes').value.trim(),
  };

  try {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      const msg = data.errors ? data.errors.map((er) => er.msg).join(' ') : (data.error || 'Booking failed.');
      showFormAlert(msg, 'danger');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm Appointment';
      return;
    }

    // Store appointment in session
    sessionStorage.setItem('ftr_appointment', JSON.stringify(data.appointment));
    window.location.href = '/confirmation';
  } catch (err) {
    showFormAlert('Network error. Please check your connection and try again.', 'danger');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Confirm Appointment';
  }
});

function showFormAlert(msg, type) {
  formAlert.className = `alert alert-${type}`;
  formAlert.textContent = msg;
  formAlert.classList.remove('d-none');
  formAlert.scrollIntoView({ behavior: 'smooth' });
}

// ---- Utility ----
function formatTime(t) {
  if (!t) return '';
  const [h, min] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${(h % 12) || 12}:${String(min).padStart(2, '0')} ${ampm}`;
}
function formatDisplayDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[parseInt(m, 10) - 1]} ${parseInt(day, 10)}, ${y}`;
}
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- Init ----
loadServices();
