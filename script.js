/* ============================================================
   PLANNING MAMIE — script.js
   Réservations partagées via Firebase Realtime Database.
   Chaque membre de la famille voit les réservations en temps réel.
   ============================================================ */

// ----------------------------------------------------------------
// ⚙️  CONFIGURATION FIREBASE
//
//  👉 ÉTAPES POUR OBTENIR VOS CLÉS :
//     1. Allez sur https://console.firebase.google.com
//     2. Créez un projet (ex: "planning-lucie")
//     3. Cliquez sur l'icône </> (Web) pour enregistrer une app
//     4. Copiez les valeurs de "firebaseConfig" ici-dessous
//     5. Dans "Realtime Database", créez une base de données
//        et choisissez les règles de test (lecture/écriture libre)
//
//  ⚠️ Remplacez TOUTES les valeurs "VOTRE_..." ci-dessous
// ----------------------------------------------------------------
// Import the functions you need from the SDKs you need

// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyAaTdU8b-_NRH-Md7TxnSFpnLIJMJiLTcI",
  authDomain: "planning-lucie.firebaseapp.com",
  databaseURL: "https://planning-lucie-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "planning-lucie",
  storageBucket: "planning-lucie.firebasestorage.app",
  messagingSenderId: "139137749092",
  appId: "1:139137749092:web:0386f1e11819a5efaecf71"
};
// Initialize Firebase


// ----------------------------------------------------------------
// CONFIGURATION DU PLANNING
// ----------------------------------------------------------------
const CONFIG = {
  startHour:   8,   // Heure de début (08:00)
  endHour:    20,   // Heure de fin   (20:00)
  slotMin:    30,   // Durée d'un créneau en minutes
  quietMargin: 5,   // Marge option tranquillité (minutes)
};

// ----------------------------------------------------------------
// ÉTAT DE L'APPLICATION
// ----------------------------------------------------------------
let state = {
  date:         todayString(),
  reservations: {},
  pendingSlotId: null,
  pendingDeleteSlotId: null,
  dbRef: null,
};

// ----------------------------------------------------------------
// FIREBASE — Initialisation & écoute temps réel
// ----------------------------------------------------------------

firebase.initializeApp(firebaseConfig);
const db          = firebase.database();

/** Écoute les réservations du jour sélectionné en temps réel */
function listenToDate(date) {
  if (state.dbRef) state.dbRef.off();

  state.dbRef = db.ref(`reservations/${date}`);

  state.dbRef.on('value', (snapshot) => {
    state.reservations = snapshot.val() || {};
    renderGrid();
  }, (error) => {
    console.error('Firebase error:', error);
    showToast('❌ Erreur de connexion Firebase', true);
  });
}

/** Indicateur de connexion visuel */
db.ref('.info/connected').on('value', (snap) => {
  const dot   = document.getElementById('firebase-dot');
  const label = document.getElementById('firebase-label');
  if (snap.val() === true) {
    dot.className     = 'firebase-dot connected';
    label.textContent = '✅ Connecté — planning partagé en direct';
  } else {
    dot.className     = 'firebase-dot disconnected';
    label.textContent = '⚠️ Hors connexion…';
  }
});

// ----------------------------------------------------------------
// UTILITAIRES
// ----------------------------------------------------------------

function todayString() {
  return new Date().toISOString().split('T')[0];
}

function minsToTime(totalMins) {
  const h = Math.floor(totalMins / 60).toString().padStart(2, '0');
  const m = (totalMins % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

function nowInMins() {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

function isSlotPast(slot) {
  if (state.date !== todayString()) return false;
  return slot.end <= nowInMins();
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ----------------------------------------------------------------
// GÉNÉRATION DES CRÉNEAUX
// ----------------------------------------------------------------

function generateSlots() {
  const slots = [];
  const startMins = CONFIG.startHour * 60;
  const endMins   = CONFIG.endHour   * 60;
  for (let t = startMins; t < endMins; t += CONFIG.slotMin) {
    slots.push({
      id:    String(t),
      start: t,
      end:   t + CONFIG.slotMin,
      label: `${minsToTime(t)} – ${minsToTime(t + CONFIG.slotMin)}`,
    });
  }
  return slots;
}

// ----------------------------------------------------------------
// FIREBASE — Écriture / Suppression
// ----------------------------------------------------------------

async function setReservation(slotId, name, tranquillite) {
  await db.ref(`reservations/${state.date}/${slotId}`).set({
    name, tranquillite, timestamp: Date.now(),
  });
}

async function deleteReservation(slotId) {
  await db.ref(`reservations/${state.date}/${slotId}`).remove();
}

// ----------------------------------------------------------------
// LOGIQUE TRANQUILLITÉ
// ----------------------------------------------------------------

function getSlotInfo(slot, allSlots) {
  const res = state.reservations[slot.id];

  if (isSlotPast(slot)) {
    return { status: 'past', displayName: res ? res.name : '', tranquillite: res ? res.tranquillite : false };
  }

  if (res) {
    return { status: 'booked', displayName: res.name, tranquillite: res.tranquillite };
  }

  const prevSlot = allSlots.find(s => s.end === slot.start);
  if (prevSlot) {
    const prevRes = state.reservations[prevSlot.id];
    if (prevRes && prevRes.tranquillite) {
      return {
        status: 'restricted',
        reason:      `🕊️ Tranquillité de ${prevRes.name}`,
        arrivalNote: `Arrivée : ${minsToTime(slot.start + CONFIG.quietMargin)}`,
        departNote:  `Départ : ${minsToTime(slot.end)}`,
      };
    }
  }

  const nextSlot = allSlots.find(s => s.start === slot.end);
  if (nextSlot) {
    const nextRes = state.reservations[nextSlot.id];
    if (nextRes && nextRes.tranquillite) {
      return {
        status: 'restricted',
        reason:      `🕊️ Tranquillité de ${nextRes.name}`,
        arrivalNote: `Arrivée : ${minsToTime(slot.start)}`,
        departNote:  `Départ : ${minsToTime(slot.end - CONFIG.quietMargin)}`,
      };
    }
  }

  return { status: 'free' };
}

// ----------------------------------------------------------------
// RENDU DE LA GRILLE
// ----------------------------------------------------------------

function renderGrid() {
  const grid  = document.getElementById('planning-grid');
  const slots = generateSlots();
  grid.innerHTML = '';

  slots.forEach(slot => {
    const info = getSlotInfo(slot, slots);
    const card = document.createElement('div');
    card.className = `slot ${info.status}`;

    let inner = `<div class="slot-time">${slot.label}</div>`;

    if (info.status === 'free') {
      inner += `<div class="slot-status">✅ Disponible</div>`;
      card.addEventListener('click', () => openReservationModal(slot));

    } else if (info.status === 'booked') {
      inner += `<div class="slot-name">👤 ${escapeHtml(info.displayName)}</div>`;
      if (info.tranquillite) inner += `<div class="slot-tranquillite-badge">🕊️ Tranquillité</div>`;
      inner += `<button class="slot-delete-btn" title="Annuler cette réservation">✕ Annuler</button>`;

    } else if (info.status === 'restricted') {
      inner += `<div class="slot-status" style="font-size:0.72rem">${info.reason}</div>`;
      inner += `<div class="slot-status" style="font-size:0.75rem">${info.arrivalNote}</div>`;
      inner += `<div class="slot-status" style="font-size:0.75rem">${info.departNote}</div>`;
      card.addEventListener('click', () => openReservationModal(slot));

    } else if (info.status === 'past') {
      inner += `<div class="slot-status">⏰ Passé</div>`;
      if (info.displayName) {
        inner += `<div class="slot-name" style="opacity:0.5">👤 ${escapeHtml(info.displayName)}</div>`;
      }
    }

    card.innerHTML = inner;

    // Attacher le bouton d'annulation après injection HTML
    if (info.status === 'booked') {
      card.querySelector('.slot-delete-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openDeleteModal(slot, info.displayName);
      });
    }

    grid.appendChild(card);
  });
}

// ----------------------------------------------------------------
// MODALE DE RÉSERVATION
// ----------------------------------------------------------------

function openReservationModal(slot) {
  state.pendingSlotId = slot.id;
  document.getElementById('modal-title').textContent = `Réserver ${slot.label}`;
  document.getElementById('prenom-input').value = '';
  document.getElementById('tranquillite-check').checked = false;
  document.getElementById('modal-overlay').classList.add('active');
  setTimeout(() => document.getElementById('prenom-input').focus(), 80);
}

function closeReservationModal() {
  document.getElementById('modal-overlay').classList.remove('active');
  state.pendingSlotId = null;
}

async function confirmReservation() {
  const prenom = document.getElementById('prenom-input').value.trim();
  if (!prenom) {
    const inp = document.getElementById('prenom-input');
    inp.focus();
    inp.style.borderColor = 'var(--rouge)';
    setTimeout(() => { inp.style.borderColor = ''; }, 1200);
    return;
  }

  const tranquillite = document.getElementById('tranquillite-check').checked;
  const slotId = state.pendingSlotId;

  // Anti-doublon : vérification au moment de confirmer
  if (state.reservations[slotId]) {
    showToast('⚠️ Ce créneau vient d\'être réservé !', true);
    closeReservationModal();
    return;
  }

  try {
    await setReservation(slotId, prenom, tranquillite);
    closeReservationModal();
    const slots = generateSlots();
    const slot  = slots.find(s => s.id === slotId);
    let msg = `✅ Réservé ! ${prenom} — ${slot ? slot.label : ''}`;
    if (tranquillite) msg += ' 🕊️';
    showToast(msg);
  } catch (err) {
    console.error(err);
    showToast('❌ Erreur lors de la réservation. Réessayez.', true);
  }
}

// ----------------------------------------------------------------
// MODALE DE SUPPRESSION
// ----------------------------------------------------------------

function openDeleteModal(slot, bookedName) {
  state.pendingDeleteSlotId = slot.id;
  document.getElementById('delete-title').textContent = `Annuler ${slot.label}`;
  document.getElementById('delete-info').innerHTML =
    `Cette visite est réservée pour <strong>${escapeHtml(bookedName)}</strong>.<br>
     Entrez votre prénom pour confirmer l'annulation.`;
  document.getElementById('delete-prenom').value = '';
  document.getElementById('delete-overlay').classList.add('active');
  setTimeout(() => document.getElementById('delete-prenom').focus(), 80);
}

function closeDeleteModal() {
  document.getElementById('delete-overlay').classList.remove('active');
  state.pendingDeleteSlotId = null;
}

async function confirmDelete() {
  const slotId      = state.pendingDeleteSlotId;
  const saisi       = document.getElementById('delete-prenom').value.trim().toLowerCase();
  const reservation = state.reservations[slotId];

  if (!reservation) {
    showToast('⚠️ Cette réservation n\'existe plus.', true);
    closeDeleteModal();
    return;
  }

  // Vérification prénom (insensible à la casse)
  if (saisi !== reservation.name.toLowerCase()) {
    const inp = document.getElementById('delete-prenom');
    inp.style.borderColor = 'var(--rouge)';
    inp.focus();
    setTimeout(() => { inp.style.borderColor = ''; }, 1400);
    showToast('❌ Prénom incorrect. Seule la personne concernée peut annuler.', true);
    return;
  }

  try {
    await deleteReservation(slotId);
    closeDeleteModal();
    showToast(`🗑️ Réservation de ${reservation.name} annulée.`);
  } catch (err) {
    console.error(err);
    showToast('❌ Erreur lors de l\'annulation. Réessayez.', true);
  }
}

// ----------------------------------------------------------------
// TOAST
// ----------------------------------------------------------------

let toastTimer = null;

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show' + (isError ? ' error' : '');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.classList.remove('show'); }, 3800);
}

// ----------------------------------------------------------------
// INITIALISATION
// ----------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {

  // Sélecteur de date
  const picker = document.getElementById('date-picker');
  picker.value = state.date;
  picker.min   = todayString();
  picker.addEventListener('change', () => {
    state.date = picker.value;
    listenToDate(state.date);
  });

  // Modale réservation
  document.getElementById('btn-cancel').addEventListener('click', closeReservationModal);
  document.getElementById('btn-confirm').addEventListener('click', confirmReservation);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeReservationModal();
  });
  document.getElementById('prenom-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  confirmReservation();
    if (e.key === 'Escape') closeReservationModal();
  });

  // Modale suppression
  document.getElementById('delete-cancel').addEventListener('click', closeDeleteModal);
  document.getElementById('delete-confirm').addEventListener('click', confirmDelete);
  document.getElementById('delete-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'delete-overlay') closeDeleteModal();
  });
  document.getElementById('delete-prenom').addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  confirmDelete();
    if (e.key === 'Escape') closeDeleteModal();
  });

  // Connexion Firebase & écoute initiale
  listenToDate(state.date);

  // Rafraîchissement auto (créneaux passés)
  setInterval(() => {
    if (state.date === todayString()) renderGrid();
  }, 60_000);
});
