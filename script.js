/**
 * CSTOPOCONSTRUCCIONES - Admin Dashboard
 * Panel de Gestión de Calidad Corporativa
 * Versión unificada - Producción 2026
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, collection, query, orderBy, onSnapshot, doc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// ============================================
// CONFIGURACIÓN DE FIREBASE
// ============================================
const firebaseConfig = {
    apiKey: "AIzaSyCHrOxQRyu-rH9tfcdWeYMw-lQY-990tg4",
    authDomain: "cstopoconstruccioones.firebaseapp.com",
    projectId: "cstopoconstruccioones",
    storageBucket: "cstopoconstruccioones.firebasestorage.app",
    messagingSenderId: "1052583549031",
    appId: "1:1052583549031:web:181a7801785ad3a845dcc2"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// ============================================
// CONFIGURACIÓN DE ADMINISTRADORES
// ============================================
const ADMIN_EMAILS = [
    'topoconstruccionesstm@gmail.com',
    'jorgeisaax0111@gmail.com'
].map(e => e.toLowerCase());

// ============================================
// PREGUNTAS DE LA ENCUESTA
// ============================================
const questionsNames = [
    "Precisión técnica en los levantamientos ejecutados.",
    "Puntualidad del personal en campo.",
    "Calidad y claridad de los planos y carteras entregados.",
    "Uso de tecnología adecuada (GPS, Estación Total).",
    "Cumplimiento de normas de seguridad industrial.",
    "Tiempo de respuesta ante solicitudes urgentes.",
    "Comunicación técnica con el personal encargado.",
    "Orden y limpieza en el área de intervención."
];

// ============================================
// ESTADO GLOBAL
// ============================================
let allSurveys = [];
let currentUser = null;
let isAdmin = false;
let currentPage = 1;
let unsubscribeListener = null;
const PAGE_SIZE = 10;

// ============================================
// UTILIDADES
// ============================================

/**
 * Escapa HTML para prevenir XSS
 */
function escapeHTML(str) {
    if (!str || typeof str !== 'string') return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Formatea fecha de Firestore
 */
function formatDate(timestamp) {
    if (!timestamp?.seconds) return '---';
    return new Date(timestamp.seconds * 1000).toLocaleDateString('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
}

/**
 * Genera estrellas HTML seguras
 */
function getStarsHTML(rating) {
    const r = Math.max(0, Math.min(5, Number(rating) || 0));
    return '★'.repeat(r) + '☆'.repeat(5 - r);
}

/**
 * Debounce para búsqueda
 */
function debounce(fn, delay = 300) {
    let timeoutId;
    return function (...args) {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => fn.apply(this, args), delay);
    };
}

/**
 * Traduce errores de Firebase
 */
function translateFirebaseError(code) {
    const messages = {
        'auth/invalid-email': 'Correo electrónico inválido.',
        'auth/user-not-found': 'No existe una cuenta con ese correo.',
        'auth/wrong-password': 'Contraseña incorrecta.',
        'auth/invalid-credential': 'Credenciales inválidas.',
        'auth/too-many-requests': 'Demasiados intentos. Intente más tarde.',
        'auth/network-request-failed': 'Error de conexión. Verifique su internet.'
    };
    return messages[code] || 'Error de autenticación. Intente de nuevo.';
}

// ============================================
// AUTENTICACIÓN
// ============================================

function initAuth() {
    onAuthStateChanged(auth, (user) => {
        currentUser = user;
        
        if (user) {
            const email = user.email?.toLowerCase();
            isAdmin = ADMIN_EMAILS.includes(email);
            
            if (!isAdmin) {
                Swal.fire({
                    title: 'Acceso Denegado',
                    text: 'Su correo no tiene permisos de administrador.',
                    icon: 'error',
                    confirmButtonColor: '#f97316'
                }).then(() => {
                    signOut(auth);
                });
                return;
            }
            
            // Acceso concedido
            showDashboard();
        } else {
            // No autenticado
            showAuthGate();
        }
    });
}

async function handleLogin() {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-pass').value.trim();
    const errorEl = document.getElementById('auth-error');
    const btnLogin = document.getElementById('btn-login');
    
    if (!email || !password) {
        errorEl.textContent = 'Complete todos los campos.';
        errorEl.style.display = 'block';
        return;
    }
    
    btnLogin.disabled = true;
    btnLogin.textContent = 'Ingresando...';
    errorEl.style.display = 'none';
    
    try {
        await signInWithEmailAndPassword(auth, email, password);
        // onAuthStateChanged se encargará del resto
    } catch (error) {
        errorEl.textContent = translateFirebaseError(error.code);
        errorEl.style.display = 'block';
        btnLogin.disabled = false;
        btnLogin.textContent = 'Acceder al Sistema';
    }
}

function handleLogout() {
    Swal.fire({
        title: '¿Cerrar sesión?',
        text: 'Será redirigido a la pantalla de acceso.',
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#f97316',
        confirmButtonText: 'Sí, salir',
        cancelButtonText: 'Cancelar'
    }).then((result) => {
        if (result.isConfirmed) {
            signOut(auth);
        }
    });
}

function showDashboard() {
    document.getElementById('auth-gate').style.display = 'none';
    document.getElementById('dashboard').style.display = 'block';
    document.getElementById('user-display').textContent = currentUser.email;
    startRealtimeListener();
}

function showAuthGate() {
    document.getElementById('auth-gate').style.display = 'flex';
    document.getElementById('dashboard').style.display = 'none';
    stopRealtimeListener();
}

// ============================================
// FIRESTORE - TIEMPO REAL
// ============================================

function startRealtimeListener() {
    if (unsubscribeListener) {
        unsubscribeListener();
    }
    
    showLoader();
    
    const q = query(collection(db, "encuestas"), orderBy("fecha", "desc"));
    
    unsubscribeListener = onSnapshot(q, (snapshot) => {
        allSurveys = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
        currentPage = 1;
        refreshUI();
        hideLoader();
    }, (error) => {
        console.error('Error en Firestore:', error);
        hideLoader();
        showErrorState();
    });
}

function stopRealtimeListener() {
    if (unsubscribeListener) {
        unsubscribeListener();
        unsubscribeListener = null;
    }
}

async function deleteSurvey(docId) {
    const result = await Swal.fire({
        title: '¿Eliminar registro?',
        text: 'Esta acción no se puede deshacer en Firestore.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    });
    
    if (!result.isConfirmed) return;
    
    Swal.fire({
        title: 'Eliminando...',
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading()
    });
    
    try {
        await deleteDoc(doc(db, "encuestas", docId));
        Swal.fire({
            title: 'Eliminado',
            text: 'El registro ha sido removido exitosamente.',
            icon: 'success',
            confirmButtonColor: '#f97316',
            timer: 2000
        });
        // El listener en tiempo real actualizará la UI automáticamente
    } catch (error) {
        console.error('Error eliminando:', error);
        Swal.fire({
            title: 'Error',
            text: 'No se pudo eliminar la encuesta. Intente de nuevo.',
            icon: 'error',
            confirmButtonColor: '#f97316'
        });
    }
}

// ============================================
// FILTROS Y BÚSQUEDA
// ============================================

function applyFilters() {
    const searchTerm = document.getElementById('search-box').value.toLowerCase();
    const ratingFilter = document.getElementById('filter-rating').value;
    const sortDir = document.getElementById('sort-date').value;
    
    let filtered = allSurveys.filter(item => {
        const matchesSearch = (
            (item.nombre || '').toLowerCase().includes(searchTerm) ||
            (item.correo || '').toLowerCase().includes(searchTerm) ||
            (item.empresa || '').toLowerCase().includes(searchTerm)
        );
        
        let matchesRating = true;
        if (ratingFilter === '5') matchesRating = item.rating === 5;
        else if (ratingFilter === '4') matchesRating = item.rating >= 4;
        else if (ratingFilter === '3') matchesRating = item.rating <= 3;
        
        return matchesSearch && matchesRating;
    });
    
    filtered.sort((a, b) => {
        const timeA = a.fecha?.seconds || 0;
        const timeB = b.fecha?.seconds || 0;
        return sortDir === 'asc' ? timeA - timeB : timeB - timeA;
    });
    
    return filtered;
}

const debouncedSearch = debounce(() => {
    currentPage = 1;
    refreshUI();
}, 300);

// ============================================
// RENDERIZADO DE UI
// ============================================

function refreshUI() {
    const filtered = applyFilters();
    const total = allSurveys.length;
    const avg = total > 0 ? allSurveys.reduce((sum, s) => sum + (s.rating || 0), 0) / total : 0;
    
    updateMetrics(total, avg);
    renderTable(filtered);
    updatePagination(filtered.length);
}

function updateMetrics(total, avg) {
    document.getElementById('metric-total').textContent = total;
    document.getElementById('metric-avg').textContent = avg.toFixed(1);
}

function renderTable(data) {
    const tbody = document.getElementById('data-body');
    const start = (currentPage - 1) * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, data.length);
    const pageItems = data.slice(start, end);
    
    tbody.innerHTML = '';
    
    if (pageItems.length === 0) {
        document.getElementById('empty-view').style.display = 'block';
        document.getElementById('error-state').style.display = 'none';
        return;
    }
    
    document.getElementById('empty-view').style.display = 'none';
    document.getElementById('error-state').style.display = 'none';
    
    pageItems.forEach(item => {
        const dateStr = formatDate(item.fecha);
        const name = escapeHTML(item.nombre || 'N/A');
        const company = escapeHTML(item.empresa || 'Particular');
        const email = escapeHTML(item.correo || '---');
        const phone = escapeHTML(item.telefono || '---');
        const starsHTML = getStarsHTML(item.rating);
        
        // Fila principal
        const tr = document.createElement('tr');
        tr.className = 'row-survey';
        tr.setAttribute('data-id', item.id);
        tr.setAttribute('tabindex', '0');
        tr.setAttribute('aria-expanded', 'false');
        tr.setAttribute('role', 'button');
        tr.setAttribute('aria-label', `Encuesta de ${name}`);
        
        tr.innerHTML = `
            <td><span style="color: var(--slate-700); font-weight: 500;">${dateStr}</span></td>
            <td>
                <div style="font-weight: 600;">${name}</div>
                <div style="font-size: 0.75rem; color: var(--slate-700);">${company}</div>
            </td>
            <td>
                <div>${email}</div>
                <div style="font-size: 0.75rem; color: var(--slate-700);">${phone}</div>
            </td>
            <td><div class="stars" aria-label="${item.rating || 0} de 5 estrellas">${starsHTML}</div></td>
            <td style="text-align: right;">
                <button class="btn-icon delete-btn" data-id="${item.id}" aria-label="Eliminar encuesta de ${name}">
                    <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                    </svg>
                </button>
            </td>
        `;
        
        // Evento para expandir
        tr.addEventListener('click', (e) => {
            if (!e.target.closest('.delete-btn')) {
                toggleDetail(item.id);
            }
        });
        
        tr.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleDetail(item.id);
            }
        });
        
        // Fila de detalle
        const detailTr = document.createElement('tr');
        detailTr.className = 'detail-row';
        detailTr.id = `detail-${item.id}`;
        
        const detailTd = document.createElement('td');
        detailTd.colSpan = 5;
        detailTd.style.padding = '0';
        detailTd.style.border = 'none';
        
        const detailContent = document.createElement('div');
        detailContent.className = 'detail-content';
        
        // Comentario
        const commentDiv = document.createElement('div');
        commentDiv.className = 'q-item';
        commentDiv.style.gridColumn = 'span 2';
        commentDiv.style.borderLeft = '4px solid var(--primary)';
        commentDiv.innerHTML = `
            <span class="q-title">Comentario Final del Cliente</span>
            <p class="q-ans" style="font-style: italic;">"${escapeHTML(item.comentario || 'Sin comentarios adicionales.')}"</p>
        `;
        detailContent.appendChild(commentDiv);
        
        // Respuestas técnicas
        if (item.respuestas && typeof item.respuestas === 'object') {
            for (const [idx, val] of Object.entries(item.respuestas)) {
                const i = parseInt(idx, 10);
                const questionText = questionsNames[i] || `Pregunta adicional ${i + 1}`;
                
                const qDiv = document.createElement('div');
                qDiv.className = 'q-item';
                qDiv.innerHTML = `
                    <span class="q-title">${escapeHTML(questionText)}</span>
                    <p class="q-ans">${escapeHTML(String(val))}</p>
                `;
                detailContent.appendChild(qDiv);
            }
        } else {
            const emptyMsg = document.createElement('p');
            emptyMsg.className = 'empty-state';
            emptyMsg.textContent = 'No hay desglose de respuestas disponible.';
            detailContent.appendChild(emptyMsg);
        }
        
        detailTd.appendChild(detailContent);
        detailTr.appendChild(detailTd);
        
        tbody.appendChild(tr);
        tbody.appendChild(detailTr);
    });
}

function toggleDetail(id) {
    const detailRow = document.getElementById(`detail-${id}`);
    const surveyRow = document.querySelector(`tr.row-survey[data-id="${id}"]`);
    
    if (!detailRow) return;
    
    const isVisible = detailRow.style.display === 'table-row';
    
    // Cerrar todas las demás
    document.querySelectorAll('.detail-row').forEach(row => row.style.display = 'none');
    document.querySelectorAll('.row-survey').forEach(row => {
        row.classList.remove('row-active');
        row.setAttribute('aria-expanded', 'false');
    });
    
    // Abrir la seleccionada si estaba cerrada
    if (!isVisible) {
        detailRow.style.display = 'table-row';
        if (surveyRow) {
            surveyRow.classList.add('row-active');
            surveyRow.setAttribute('aria-expanded', 'true');
        }
        detailRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function updatePagination(totalItems) {
    const totalPages = Math.ceil(totalItems / PAGE_SIZE) || 1;
    const container = document.getElementById('pagination');
    const prevBtn = document.getElementById('btn-prev-page');
    const nextBtn = document.getElementById('btn-next-page');
    const infoSpan = document.getElementById('page-info');
    
    if (totalPages <= 1) {
        container.style.display = 'none';
        return;
    }
    
    container.style.display = 'flex';
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
    infoSpan.textContent = `Página ${currentPage} de ${totalPages}`;
}

function showLoader() {
    document.getElementById('loader').style.display = 'block';
    document.getElementById('data-body').innerHTML = '';
    document.getElementById('empty-view').style.display = 'none';
    document.getElementById('error-state').style.display = 'none';
}

function hideLoader() {
    document.getElementById('loader').style.display = 'none';
}

function showErrorState() {
    document.getElementById('loader').style.display = 'none';
    document.getElementById('data-body').innerHTML = '';
    document.getElementById('empty-view').style.display = 'none';
    document.getElementById('error-state').style.display = 'block';
}

// ============================================
// EVENT LISTENERS
// ============================================

function setupEventListeners() {
    // Login
    document.getElementById('btn-login').addEventListener('click', handleLogin);
    
    // Permitir login con Enter
    document.getElementById('login-pass').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleLogin();
    });
    
    // Logout
    document.getElementById('btn-logout').addEventListener('click', handleLogout);
    
    // Búsqueda con debounce
    document.getElementById('search-box').addEventListener('input', debouncedSearch);
    
    // Filtros
    document.getElementById('filter-rating').addEventListener('change', () => {
        currentPage = 1;
        refreshUI();
    });
    
    document.getElementById('sort-date').addEventListener('change', () => {
        currentPage = 1;
        refreshUI();
    });
    
    // Paginación
    document.getElementById('btn-prev-page').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            refreshUI();
            document.querySelector('.table-container').scrollIntoView({ behavior: 'smooth' });
        }
    });
    
    document.getElementById('btn-next-page').addEventListener('click', () => {
        const filtered = applyFilters();
        const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
        if (currentPage < totalPages) {
            currentPage++;
            refreshUI();
            document.querySelector('.table-container').scrollIntoView({ behavior: 'smooth' });
        }
    });
    
    // Delegación para botones de eliminar
    document.getElementById('data-body').addEventListener('click', (e) => {
        const deleteBtn = e.target.closest('.delete-btn');
        if (deleteBtn) {
            e.stopPropagation();
            const docId = deleteBtn.getAttribute('data-id');
            if (docId) deleteSurvey(docId);
        }
    });
}

// ============================================
// INICIALIZACIÓN
// ============================================

document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    initAuth();
});